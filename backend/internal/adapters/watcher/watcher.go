// Watches firmware files and what lies beside them: the screen and the avatar, and what agents read of the skill.
package watcher

import (
	"errors"
	"io/fs"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	// firmwareDebounce waits for the end of a build, which writes several files.
	firmwareDebounce = 150 * time.Millisecond
	// promptwareDebounce waits for the end of one save, which an editor does in several steps.
	promptwareDebounce = 40 * time.Millisecond
)

var (
	errWatcherClosed = errors.New("skill watcher is closed")
	errNotAbsolute   = errors.New("watch a firmware by its absolute path")
)

// change is what a file event means to a watched firmware.
type change uint8

const (
	noChange change = iota
	firmwareChange
	promptwareChange
)

// role is what a watched folder is to a firmware.
type role uint8

const (
	roleBeside     role = iota + 1 // the folder of the firmware
	roleLinked                     // the folder of the file that the firmware is a link to
	roleScreen                     // the screen's folder, or one below it
	roleReferences                 // references/, which agents read
	roleAbove                      // the nearest folder there is, while the folder of the firmware is missing
)

// watched is one firmware, and the folders that tell of its changes, by their real paths. A folder can have two roles.
type watched struct {
	firmware string
	folders  map[string][]role
	timers   map[change]*time.Timer
}

var _ contracts.SkillWatcher = (*SkillWatcher)(nil)

// SkillWatcher hears of changes from the file system, and tells of each firmware once a change is over.
type SkillWatcher struct {
	tell   map[change]func(firmware string)
	wait   map[change]time.Duration
	events *fsnotify.Watcher
	fired  chan firing
	stop   chan struct{}
	done   chan struct{}

	mu     sync.Mutex
	closed bool
	skills map[string]*watched // by the path of the firmware
	heard  map[string]bool     // the folders that events come from
}

type firing struct {
	firmware string
	change   change
	timer    *time.Timer
}

// NewSkillWatcher starts a watcher. Both functions get the path of a firmware, and are called one at a time.
func NewSkillWatcher(onFirmware, onPromptware func(firmware string)) (*SkillWatcher, error) {
	return newSkillWatcher(onFirmware, onPromptware, firmwareDebounce)
}

func newSkillWatcher(onFirmware, onPromptware func(firmware string), debounce time.Duration) (*SkillWatcher, error) {
	events, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	w := &SkillWatcher{
		tell:   map[change]func(string){firmwareChange: onFirmware, promptwareChange: onPromptware},
		wait:   map[change]time.Duration{firmwareChange: debounce, promptwareChange: min(debounce, promptwareDebounce)},
		events: events,
		fired:  make(chan firing),
		stop:   make(chan struct{}),
		done:   make(chan struct{}),
		skills: make(map[string]*watched),
		heard:  make(map[string]bool),
	}
	go w.run()
	return w, nil
}

// WatchSkill watches a firmware file from now on, also while nothing lies at its path.
func (w *SkillWatcher) WatchSkill(firmware string) error {
	if !filepath.IsAbs(firmware) {
		return errNotAbsolute
	}
	firmware = filepath.Clean(firmware)
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed {
		return errWatcherClosed
	}
	if w.skills[firmware] != nil {
		return nil
	}
	skill := &watched{firmware: firmware, timers: make(map[change]*time.Timer)}
	w.skills[firmware] = skill
	return w.attach(skill)
}

// Close ends the watcher. Nothing is told after it returns.
func (w *SkillWatcher) Close() error {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		<-w.done
		return nil
	}
	w.closed = true
	for _, skill := range w.skills {
		for _, timer := range skill.timers {
			timer.Stop()
		}
	}
	close(w.stop)
	err := w.events.Close()
	w.mu.Unlock()
	<-w.done
	return err
}

func (w *SkillWatcher) run() {
	defer close(w.done)
	for {
		select {
		case <-w.stop:
			return
		case event, open := <-w.events.Events:
			if !open {
				return
			}
			w.hear(event)
		case _, open := <-w.events.Errors:
			if !open {
				return
			}
		case over := <-w.fired:
			w.mu.Lock()
			skill := w.skills[over.firmware]
			last := !w.closed && skill.timers[over.change] == over.timer // a later change started another one
			if last {
				delete(skill.timers, over.change)
			}
			w.mu.Unlock()
			if last {
				w.tell[over.change](over.firmware)
			}
		}
	}
}

// hear finds the firmware an event is about. A folder that comes, goes, or is replaced changes what is watched.
func (w *SkillWatcher) hear(event fsnotify.Event) {
	if event.Op == fsnotify.Chmod {
		return
	}
	path := filepath.Clean(event.Name)
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.closed {
		return
	}
	moved := event.Has(fsnotify.Create) || event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename)
	if moved {
		w.drop(path)
	}
	for _, skill := range w.skills {
		var means [2]change
		for _, as := range skill.folders[filepath.Dir(path)] {
			switch meaning(skill, as, filepath.Base(path)) {
			case firmwareChange:
				means[0] = firmwareChange
			case promptwareChange:
				means[1] = promptwareChange
			}
		}
		if moved && skill.isTouched(path) {
			wasMissing := skill.isMissing()
			_ = w.attach(skill)
			if wasMissing && !skill.isMissing() {
				means = [2]change{firmwareChange, promptwareChange}
			}
		}
		for _, one := range means {
			if one != noChange {
				w.schedule(skill, one)
			}
		}
	}
}

// meaning says what a file or folder called name is to a firmware, in a folder with a role.
func meaning(skill *watched, as role, name string) change {
	if isScratch(name) {
		return noChange
	}
	switch as {
	case roleBeside:
		switch name {
		case filepath.Base(skill.firmware), contracts.ScreenFolder, contracts.BlueprintAvatarFile:
			return firmwareChange
		case "SKILL.md", "references":
			return promptwareChange
		}
	case roleLinked:
		if real, err := filepath.EvalSymlinks(skill.firmware); err != nil || filepath.Base(real) == name {
			return firmwareChange
		}
	case roleScreen:
		return firmwareChange
	case roleReferences:
		if strings.EqualFold(filepath.Ext(name), ".md") {
			return promptwareChange
		}
	}
	return noChange
}

// isMissing says whether the folder of the firmware was not there at the last look.
func (skill *watched) isMissing() bool {
	for _, roles := range skill.folders {
		for _, as := range roles {
			if as == roleAbove {
				return true
			}
		}
	}
	return false
}

// isTouched says whether something that came or went at a path can change which folders tell of the firmware.
func (skill *watched) isTouched(path string) bool {
	if len(skill.folders[filepath.Dir(path)]) > 0 {
		return true
	}
	for folder := range skill.folders {
		if files.IsBelow(path, folder) {
			return true
		}
	}
	return false
}

// attach looks which folders tell of a firmware now, and listens to those it did not hear yet.
func (w *SkillWatcher) attach(skill *watched) error {
	skill.folders = foldersOf(skill.firmware)
	var failed []error
	for folder := range skill.folders {
		if w.heard[folder] {
			continue
		}
		if err := w.events.Add(folder); err != nil {
			failed = append(failed, err)
			continue
		}
		w.heard[folder] = true
	}
	return errors.Join(failed...)
}

// drop forgets a folder that is gone or replaced, and those below it. One that is still there is listened to anew.
func (w *SkillWatcher) drop(path string) {
	for folder := range w.heard {
		if files.IsBelow(path, folder) {
			_ = w.events.Remove(folder) // it may have ended by itself
			delete(w.heard, folder)
		}
	}
}

// foldersOf finds the folders that tell of a firmware. A folder behind a link goes by its real path, since the file system
// tells of it by one name only.
func foldersOf(firmware string) map[string][]role {
	folders := make(map[string][]role)
	add := func(folder string, as role) (real string, ok bool) {
		real, err := filepath.EvalSymlinks(folder)
		if err != nil || !files.IsDir(real) {
			return "", false
		}
		folders[real] = append(folders[real], as)
		return real, true
	}
	dir := filepath.Dir(firmware)
	beside, ok := add(dir, roleBeside)
	if !ok {
		for dir != filepath.Dir(dir) {
			dir = filepath.Dir(dir)
			if _, ok := add(dir, roleAbove); ok {
				break
			}
		}
		return folders
	}
	if real, err := filepath.EvalSymlinks(firmware); err == nil && filepath.Dir(real) != beside {
		add(filepath.Dir(real), roleLinked)
	}
	add(filepath.Join(dir, "references"), roleReferences)
	if screen, err := filepath.EvalSymlinks(filepath.Join(dir, contracts.ScreenFolder)); err == nil {
		_ = filepath.WalkDir(screen, func(path string, entry fs.DirEntry, err error) error {
			if err == nil && entry.IsDir() {
				add(path, roleScreen)
			}
			return nil
		})
	}
	return folders
}

// schedule tells of a change once no other of its kind came for a while.
func (w *SkillWatcher) schedule(skill *watched, what change) {
	if earlier := skill.timers[what]; earlier != nil {
		earlier.Stop()
	}
	over := firing{firmware: skill.firmware, change: what}
	ready := make(chan struct{})
	over.timer = time.AfterFunc(w.wait[what], func() {
		<-ready
		select {
		case w.fired <- over:
		case <-w.stop:
		}
	})
	skill.timers[what] = over.timer
	close(ready)
}

// isScratch says whether a name is one that editors and builds use on the way to a file.
func isScratch(name string) bool {
	return name == ".DS_Store" ||
		strings.HasSuffix(name, "~") ||
		strings.HasPrefix(name, ".#") ||
		strings.HasSuffix(name, ".swp") ||
		strings.HasSuffix(name, ".swx") ||
		strings.Contains(name, ".tmp.") ||
		strings.HasPrefix(name, ".baba-tmp-")
}
