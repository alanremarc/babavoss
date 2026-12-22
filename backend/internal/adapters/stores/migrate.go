// Moves babas saved in the data folder, as older versions kept them, into their homes.
package stores

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const oldSaveSuffix = ".save.json"

// oldStateDirs held the saves, resets, and open list of older versions, newest first.
func oldStateDirs(paths DataPaths) []string {
	return []string{filepath.Join(paths.StateDir, "babas"), filepath.Join(paths.StateDir, "tasks")}
}

type migration struct {
	paths DataPaths
	babas contracts.BabaStore
	// addHome makes a home known, so its babas are found by id.
	addHome func(dir string)
	logf    func(format string, args ...any)
	// homeless counts the saves that stay behind, by the home they miss.
	homeless map[string]int
}

// MigrateSaves writes every old save into its home, reads it back, and only then moves the old file to state/migrated/.
// Nothing is deleted. A run that was cut short is finished by the next one, and a finished one leaves nothing to do.
func MigrateSaves(ctx context.Context, paths DataPaths, babas contracts.BabaStore, addHome func(string), logf func(string, ...any)) {
	m := &migration{paths: paths, babas: babas, addHome: addHome, logf: logf, homeless: make(map[string]int)}
	for _, dir := range oldStateDirs(paths) {
		saves, resets := filepath.Join(dir, "saves"), filepath.Join(dir, "resets")
		for _, id := range oldBabaIDs(saves, resets) {
			if err := m.move(ctx, id, filepath.Join(saves, id+oldSaveSuffix), filepath.Join(resets, id+oldSaveSuffix)); err != nil {
				m.logf("the old save of %s stays in %s: %v", id, dir, err)
			}
		}
		if err := m.moveOpenList(filepath.Join(dir, "open.json")); err != nil {
			m.logf("the old list of open babas stays in %s: %v", dir, err)
		}
		for _, empty := range []string{saves, resets, dir} {
			_ = os.Remove(empty) // refuses a folder that still holds something
		}
	}
	for home, count := range m.homeless {
		m.logf("%d old saves stay in %s, because their home %s no longer exists", count, paths.StateDir, home)
	}
}

func oldBabaIDs(dirs ...string) []string {
	seen := make(map[string]bool)
	ids := make([]string, 0)
	for _, dir := range dirs {
		entries, _ := os.ReadDir(dir)
		for _, entry := range entries {
			id, isSave := strings.CutSuffix(entry.Name(), oldSaveSuffix)
			if isSave && !seen[id] {
				seen[id] = true
				ids = append(ids, id)
			}
		}
	}
	sort.Strings(ids)
	return ids
}

func readOldSave(path, id string) (*contracts.SaveEnvelope, error) {
	var env contracts.SaveEnvelope
	found, err := readJSON(path, &env)
	if err != nil || !found {
		return nil, err
	}
	if env.SchemaVersion != 1 || env.BabaID != id || !core.IsValidSlug(id) || env.Skill == "" {
		return nil, fmt.Errorf("%s is not a save this version knows", path)
	}
	return &env, nil
}

func (m *migration) move(ctx context.Context, id, saveFile, resetFile string) error {
	save, err := readOldSave(saveFile, id)
	if err != nil {
		return err
	}
	kept, err := readOldSave(resetFile, id)
	if err != nil {
		return err
	}
	if kept == nil && !save.Changed() {
		return m.archive(saveFile)
	}

	home := ""
	for _, env := range []*contracts.SaveEnvelope{kept, save} {
		if env != nil && env.HomeDir != "" {
			home = env.HomeDir
		}
	}
	if home == "" || !isDir(home) {
		m.homeless[home]++
		return nil
	}
	m.addHome(home)

	existing, err := m.babas.Load(ctx, id)
	if err != nil {
		return err
	}
	if kept != nil {
		if there, err := m.babas.LoadReset(ctx, id); err != nil {
			return err
		} else if there == nil {
			kept.HomeDir = home
			if err := m.write(ctx, *kept, m.babas.SaveReset, m.babas.LoadReset); err != nil {
				return err
			}
		}
	}

	if save == nil && existing == nil { // it was reset and not used since
		save = &contracts.SaveEnvelope{SchemaVersion: 1, BabaID: id, Skill: kept.Skill, Gen: kept.Gen + 1, SavedAt: kept.SavedAt}
	}
	if save != nil && (existing == nil || existing.SavedAt < save.SavedAt) {
		if existing != nil {
			raw, err := marshalIndentedLine(existing)
			if err != nil {
				return err
			}
			if err := WriteFileAtomic(m.archivePath(id+".replaced.json"), raw); err != nil {
				return err
			}
		}
		save.HomeDir = home
		if err := m.write(ctx, *save, m.babas.Save, m.babas.Load); err != nil {
			return err
		}
	}
	return errors.Join(m.archive(resetFile), m.archive(saveFile))
}

// write saves an envelope and fails unless the same comes back from the disk.
func (m *migration) write(
	ctx context.Context,
	env contracts.SaveEnvelope,
	save func(context.Context, contracts.SaveEnvelope) error,
	load func(context.Context, string) (*contracts.SaveEnvelope, error),
) error {
	env.HomeDir = absPath(env.HomeDir)
	if err := save(ctx, env); err != nil {
		return err
	}
	back, err := load(ctx, env.BabaID)
	if err != nil {
		return err
	}
	if back == nil || !reflect.DeepEqual(*back, env) {
		return fmt.Errorf("the copy in %s does not match", env.HomeDir)
	}
	return nil
}

func (m *migration) moveOpenList(file string) error {
	if !fileExists(file) {
		return nil
	}
	if !fileExists(m.paths.OpenBabasFile) {
		records, err := readOpenList(file)
		if err != nil {
			return err
		}
		if err := WriteOpenBabas(m.paths, records); err != nil {
			return err
		}
	}
	return m.archive(file)
}

// archive moves a file to the same place under state/migrated/.
func (m *migration) archive(file string) error {
	rel, err := filepath.Rel(m.paths.StateDir, file)
	if err != nil {
		return err
	}
	target := m.archivePath(rel)
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	if err := os.Rename(file, target); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// archivePath never names a file that is there already.
func (m *migration) archivePath(rel string) string {
	base := filepath.Join(m.paths.StateDir, "migrated", rel)
	target := base
	for n := 2; fileExists(target); n++ {
		target = fmt.Sprintf("%s.%d", base, n)
	}
	return target
}

// readOpenList reads a list of open babas, also one that calls them tasks. It returns nil when the file does not exist.
func readOpenList(file string) ([]contracts.OpenBabaRecord, error) {
	var parsed struct {
		Babas []contracts.OpenBabaRecord `json:"babas"`
		Tasks []contracts.OpenBabaRecord `json:"tasks"`
	}
	raw, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, err
	}
	out := make([]contracts.OpenBabaRecord, 0, len(parsed.Babas)+len(parsed.Tasks))
	seen := make(map[string]bool)
	for _, rec := range append(parsed.Babas, parsed.Tasks...) {
		rec.BabaID, rec.Skill = strings.TrimSpace(rec.BabaID), strings.TrimSpace(rec.Skill)
		if rec.BabaID == "" || rec.Skill == "" || seen[rec.BabaID] {
			continue
		}
		seen[rec.BabaID] = true
		out = append(out, rec)
	}
	return out, nil
}

// ReadOpenBabas reads the list of open babas, from where an older version kept it when there is no newer one.
func ReadOpenBabas(paths DataPaths) ([]contracts.OpenBabaRecord, error) {
	files := []string{paths.OpenBabasFile}
	for _, dir := range oldStateDirs(paths) {
		files = append(files, filepath.Join(dir, "open.json"))
	}
	for _, file := range files {
		if fileExists(file) {
			return readOpenList(file)
		}
	}
	return nil, nil
}
