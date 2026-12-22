// Conventional fsnotify skill watcher for dist/ live-reload (debounced) and SKILL.md/blueprint.json/references promptware changes.
package watcher

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/fsnotify/fsnotify"
)

const (
	// DefaultDebounce is the default debounce window for dist/ build artifact updates.
	DefaultDebounce = 150 * time.Millisecond
	// defaultPromptwareDebounce coalesces OS create+write bursts on SKILL.md, blueprint.json, and references/*.md.
	defaultPromptwareDebounce = 40 * time.Millisecond
)

// ErrWatcherClosed is returned when attempting to register watches on a closed SkillWatcher.
var ErrWatcherClosed = errors.New("skill watcher is closed")

type dirRole uint8

const (
	roleSkillRoot dirRole = iota + 1
	roleReferences
	roleDist
)

type changeKind uint8

const (
	changeDist changeKind = iota + 1
	changePromptware
)

type dirBinding struct {
	skillName string
	role      dirRole
}

type watchedSkill struct {
	name        string
	skillDir    string
	refsDir     string
	distDir     string
	watchedDirs map[string]dirRole
	distTimer   *time.Timer
	distSeq     uint64
	promptTimer *time.Timer
	promptSeq   uint64
}

type fireEvent struct {
	skillName string
	kind      changeKind
	seq       uint64
}

// SkillWatcher watches conventional skill directories (skillDir, references/, dist/) without recursive tree walks.
type SkillWatcher struct {
	mu                 sync.Mutex
	watcher            *fsnotify.Watcher
	onDistChange       func(skillName string)
	onPromptwareChange func(skillName string)
	distDebounce       time.Duration
	promptDebounce     time.Duration

	skills      map[string]*watchedSkill
	dirBindings map[string][]dirBinding

	fireCh chan fireEvent
	stopCh chan struct{}
	done   chan struct{}
	closed bool
}

// NewSkillWatcher constructs a SkillWatcher with the default 150ms dist/ debounce window.
func NewSkillWatcher(
	onDistChange func(skillName string),
	onPromptwareChange func(skillName string),
) (*SkillWatcher, error) {
	return NewSkillWatcherWithDebounce(onDistChange, onPromptwareChange, DefaultDebounce)
}

// NewSkillWatcherWithDebounce constructs a SkillWatcher with a custom dist/ debounce duration.
func NewSkillWatcherWithDebounce(
	onDistChange func(skillName string),
	onPromptwareChange func(skillName string),
	debounce time.Duration,
) (*SkillWatcher, error) {
	if debounce <= 0 {
		debounce = DefaultDebounce
	}
	promptDebounce := defaultPromptwareDebounce
	if debounce < promptDebounce {
		promptDebounce = debounce
	}

	fsw, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}

	w := &SkillWatcher{
		watcher:            fsw,
		onDistChange:       onDistChange,
		onPromptwareChange: onPromptwareChange,
		distDebounce:       debounce,
		promptDebounce:     promptDebounce,
		skills:             make(map[string]*watchedSkill),
		dirBindings:        make(map[string][]dirBinding),
		fireCh:             make(chan fireEvent, 64),
		stopCh:             make(chan struct{}),
		done:               make(chan struct{}),
	}

	go w.run()
	return w, nil
}

// WatchSkill watches a skill's conventional locations: skillDir, skillDir/references (if present), and distDir (if present).
func (w *SkillWatcher) WatchSkill(skillName, skillDir, distDir string) error {
	if skillName == "" {
		return errors.New("skillName is required")
	}
	if skillDir == "" {
		return errors.New("skillDir is required")
	}

	cleanSkillDir := cleanAbsPath(skillDir)
	if !isDir(cleanSkillDir) {
		return fmt.Errorf("skill directory does not exist: %s", cleanSkillDir)
	}

	if distDir == "" {
		distDir = filepath.Join(cleanSkillDir, "dist")
	}
	cleanDistDir := cleanAbsPath(distDir)
	cleanRefsDir := filepath.Join(cleanSkillDir, "references")

	w.mu.Lock()
	defer w.mu.Unlock()

	if w.closed {
		return ErrWatcherClosed
	}

	if existing, ok := w.skills[skillName]; ok {
		if existing.skillDir == cleanSkillDir && existing.distDir == cleanDistDir {
			// Ensure optional directories are attached if they now exist.
			if isDir(existing.refsDir) {
				_ = w.addDirBindingLocked(existing, existing.refsDir, roleReferences)
			}
			if isDir(existing.distDir) {
				_ = w.addDirBindingLocked(existing, existing.distDir, roleDist)
			}
			return nil
		}
		_ = w.unwatchSkillLocked(skillName)
	}

	skill := &watchedSkill{
		name:        skillName,
		skillDir:    cleanSkillDir,
		refsDir:     cleanRefsDir,
		distDir:     cleanDistDir,
		watchedDirs: make(map[string]dirRole),
	}

	if err := w.addDirBindingLocked(skill, cleanSkillDir, roleSkillRoot); err != nil {
		return err
	}

	if isDir(cleanRefsDir) {
		if err := w.addDirBindingLocked(skill, cleanRefsDir, roleReferences); err != nil {
			w.rollbackSkillLocked(skill)
			return err
		}
	}

	if isDir(cleanDistDir) {
		if err := w.addDirBindingLocked(skill, cleanDistDir, roleDist); err != nil {
			w.rollbackSkillLocked(skill)
			return err
		}
	}

	w.skills[skillName] = skill
	return nil
}

// UnwatchSkill removes all directory watches and cancels pending timers for skillName.
func (w *SkillWatcher) UnwatchSkill(skillName string) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed {
		return nil
	}
	return w.unwatchSkillLocked(skillName)
}

// SyncSkills reconciles the active watch set to match the discovered skills list.
func (w *SkillWatcher) SyncSkills(skills []contracts.DiscoveredSkill) error {
	desired := make(map[string]contracts.DiscoveredSkill, len(skills))
	for _, s := range skills {
		if s.Name == "" || s.Dir == "" {
			continue
		}
		desired[s.Name] = s
	}

	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		return ErrWatcherClosed
	}
	var toRemove []string
	for name := range w.skills {
		if _, ok := desired[name]; !ok {
			toRemove = append(toRemove, name)
		}
	}
	w.mu.Unlock()

	var errs []error
	for _, name := range toRemove {
		if err := w.UnwatchSkill(name); err != nil {
			errs = append(errs, err)
		}
	}
	for _, s := range skills {
		if s.Name == "" || s.Dir == "" {
			continue
		}
		if err := w.WatchSkill(s.Name, s.Dir, s.DistDir); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// WatchedSkills returns the sorted names of currently watched skills.
func (w *SkillWatcher) WatchedSkills() []string {
	w.mu.Lock()
	defer w.mu.Unlock()

	names := make([]string, 0, len(w.skills))
	for name := range w.skills {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

// Close stops all pending timers, closes the fsnotify watcher, and waits for the event loop to exit.
func (w *SkillWatcher) Close() error {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		<-w.done
		return nil
	}
	w.closed = true
	for _, skill := range w.skills {
		stopSkillTimersLocked(skill)
	}
	w.skills = make(map[string]*watchedSkill)
	w.dirBindings = make(map[string][]dirBinding)
	close(w.stopCh)
	err := w.watcher.Close()
	w.mu.Unlock()

	<-w.done
	return err
}

func (w *SkillWatcher) run() {
	defer close(w.done)

	for {
		select {
		case <-w.stopCh:
			return
		case ev, ok := <-w.watcher.Events:
			if !ok {
				return
			}
			w.handleEvent(ev)
		case _, ok := <-w.watcher.Errors:
			if !ok {
				return
			}
		case fired := <-w.fireCh:
			w.dispatchFired(fired)
		}
	}
}

func (w *SkillWatcher) handleEvent(ev fsnotify.Event) {
	if ev.Op == fsnotify.Chmod {
		return
	}

	evPath := filepath.Clean(ev.Name)
	base := filepath.Base(evPath)
	parentDir := filepath.Dir(evPath)

	w.mu.Lock()
	defer w.mu.Unlock()

	if w.closed {
		return
	}

	// If a watched directory itself was removed or renamed, drop its binding so recreation re-attaches cleanly.
	if ev.Has(fsnotify.Remove) || ev.Has(fsnotify.Rename) {
		if bindings, ok := w.dirBindings[evPath]; ok {
			copied := append([]dirBinding(nil), bindings...)
			for _, b := range copied {
				if b.role == roleReferences || b.role == roleDist {
					if skill, exists := w.skills[b.skillName]; exists {
						w.removeDirBindingLocked(skill, evPath)
					}
				}
			}
		}
	}

	bindings := w.dirBindings[parentDir]
	if len(bindings) == 0 {
		return
	}

	// Copy slice because attaching/detaching bindings may mutate w.dirBindings.
	snapshot := append([]dirBinding(nil), bindings...)

	for _, binding := range snapshot {
		skill, ok := w.skills[binding.skillName]
		if !ok {
			continue
		}

		switch binding.role {
		case roleSkillRoot:
			if evPath == skill.refsDir {
				if ev.Has(fsnotify.Create) && isDir(skill.refsDir) {
					_ = w.addDirBindingLocked(skill, skill.refsDir, roleReferences)
					if dirHasMarkdownFiles(skill.refsDir) {
						w.scheduleLocked(skill, changePromptware)
					}
				} else if ev.Has(fsnotify.Remove) || ev.Has(fsnotify.Rename) {
					w.removeDirBindingLocked(skill, skill.refsDir)
				}
				continue
			}

			if evPath == skill.distDir {
				if ev.Has(fsnotify.Create) && isDir(skill.distDir) {
					_ = w.addDirBindingLocked(skill, skill.distDir, roleDist)
					if dirHasDistFiles(skill.distDir) {
						w.scheduleLocked(skill, changeDist)
					}
				} else if ev.Has(fsnotify.Remove) || ev.Has(fsnotify.Rename) {
					w.removeDirBindingLocked(skill, skill.distDir)
					skill.distSeq++
					if skill.distTimer != nil {
						skill.distTimer.Stop()
						skill.distTimer = nil
					}
				}
				continue
			}

			if isIgnoredFilename(base) {
				continue
			}

			if base == "SKILL.md" || base == "blueprint.json" || base == "surface.json" || base == "avatar.svg" {
				w.scheduleLocked(skill, changePromptware)
			}

		case roleReferences:
			if isIgnoredFilename(base) {
				continue
			}
			if strings.EqualFold(filepath.Ext(base), ".md") {
				w.scheduleLocked(skill, changePromptware)
			}

		case roleDist:
			if isIgnoredFilename(base) {
				continue
			}
			w.scheduleLocked(skill, changeDist)
		}
	}
}

func (w *SkillWatcher) scheduleLocked(skill *watchedSkill, kind changeKind) {
	if w.closed {
		return
	}
	switch kind {
	case changeDist:
		if skill.distTimer != nil {
			skill.distTimer.Stop()
		}
		skill.distSeq++
		seq := skill.distSeq
		name := skill.name
		skill.distTimer = time.AfterFunc(w.distDebounce, func() {
			select {
			case w.fireCh <- fireEvent{skillName: name, kind: changeDist, seq: seq}:
			case <-w.stopCh:
			}
		})
	case changePromptware:
		if skill.promptTimer != nil {
			skill.promptTimer.Stop()
		}
		skill.promptSeq++
		seq := skill.promptSeq
		name := skill.name
		skill.promptTimer = time.AfterFunc(w.promptDebounce, func() {
			select {
			case w.fireCh <- fireEvent{skillName: name, kind: changePromptware, seq: seq}:
			case <-w.stopCh:
			}
		})
	}
}

func (w *SkillWatcher) dispatchFired(fired fireEvent) {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		return
	}
	skill, ok := w.skills[fired.skillName]
	if !ok {
		w.mu.Unlock()
		return
	}

	var cb func(string)
	switch fired.kind {
	case changeDist:
		if skill.distSeq != fired.seq {
			w.mu.Unlock()
			return
		}
		skill.distTimer = nil
		if !isDir(skill.distDir) {
			w.mu.Unlock()
			return
		}
		cb = w.onDistChange
	case changePromptware:
		if skill.promptSeq != fired.seq {
			w.mu.Unlock()
			return
		}
		skill.promptTimer = nil
		cb = w.onPromptwareChange
	}
	w.mu.Unlock()

	if cb != nil {
		cb(fired.skillName)
	}
}

func (w *SkillWatcher) addDirBindingLocked(skill *watchedSkill, dir string, role dirRole) error {
	if existingRole, already := skill.watchedDirs[dir]; already && existingRole == role {
		return nil
	}

	needAdd := len(w.dirBindings[dir]) == 0
	if needAdd {
		if err := w.watcher.Add(dir); err != nil {
			return err
		}
	}

	skill.watchedDirs[dir] = role
	w.dirBindings[dir] = append(w.dirBindings[dir], dirBinding{
		skillName: skill.name,
		role:      role,
	})
	return nil
}

func (w *SkillWatcher) removeDirBindingLocked(skill *watchedSkill, dir string) error {
	if _, ok := skill.watchedDirs[dir]; !ok {
		return nil
	}
	delete(skill.watchedDirs, dir)

	bindings := w.dirBindings[dir]
	filtered := bindings[:0]
	for _, b := range bindings {
		if b.skillName != skill.name {
			filtered = append(filtered, b)
		}
	}
	if len(filtered) == 0 {
		delete(w.dirBindings, dir)
		if err := w.watcher.Remove(dir); err != nil && !errors.Is(err, fsnotify.ErrNonExistentWatch) && !os.IsNotExist(err) {
			return err
		}
		return nil
	}
	w.dirBindings[dir] = filtered
	return nil
}

func (w *SkillWatcher) rollbackSkillLocked(skill *watchedSkill) {
	dirs := make([]string, 0, len(skill.watchedDirs))
	for dir := range skill.watchedDirs {
		dirs = append(dirs, dir)
	}
	for _, dir := range dirs {
		_ = w.removeDirBindingLocked(skill, dir)
	}
}

func (w *SkillWatcher) unwatchSkillLocked(skillName string) error {
	skill, ok := w.skills[skillName]
	if !ok {
		return nil
	}
	stopSkillTimersLocked(skill)
	delete(w.skills, skillName)

	dirs := make([]string, 0, len(skill.watchedDirs))
	for dir := range skill.watchedDirs {
		dirs = append(dirs, dir)
	}

	var errs []error
	for _, dir := range dirs {
		if err := w.removeDirBindingLocked(skill, dir); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func stopSkillTimersLocked(skill *watchedSkill) {
	skill.distSeq++
	if skill.distTimer != nil {
		skill.distTimer.Stop()
		skill.distTimer = nil
	}
	skill.promptSeq++
	if skill.promptTimer != nil {
		skill.promptTimer.Stop()
		skill.promptTimer = nil
	}
}

func cleanAbsPath(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		return filepath.Clean(p)
	}
	return filepath.Clean(abs)
}

func isDir(p string) bool {
	info, err := os.Stat(p)
	return err == nil && info.IsDir()
}

func isIgnoredFilename(base string) bool {
	if base == "" || base == ".DS_Store" {
		return true
	}
	if strings.HasSuffix(base, "~") ||
		strings.HasPrefix(base, ".#") ||
		strings.HasSuffix(base, ".swp") ||
		strings.HasSuffix(base, ".swx") ||
		strings.Contains(base, ".tmp.") ||
		strings.HasPrefix(base, ".baba-tmp-") {
		return true
	}
	return false
}

func dirHasMarkdownFiles(dir string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if !isIgnoredFilename(name) && strings.EqualFold(filepath.Ext(name), ".md") {
			return true
		}
	}
	return false
}

func dirHasDistFiles(dir string) bool {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return false
	}
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		if !isIgnoredFilename(entry.Name()) {
			return true
		}
	}
	return false
}
