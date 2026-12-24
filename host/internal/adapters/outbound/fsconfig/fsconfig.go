// Package fsconfig keeps the person's settings and the place of the running daemon as JSON files in the data directory.
package fsconfig

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

var _ ports.ConfigStore = (*Store)(nil)

// Store reads and writes config/settings.json and run/babavoss.json.
type Store struct {
	settingsPath string
	runInfoPath  string
	patching     sync.Mutex // a patch reads the settings before it writes them
}

// New makes nothing on disk. Directories come with the first write.
func New(dataDir string) *Store {
	return &Store{
		settingsPath: filepath.Join(dataDir, "config", "settings.json"),
		runInfoPath:  filepath.Join(dataDir, "run", "babavoss.json"),
	}
}

func (s *Store) LoadSettings(context.Context) (domain.Settings, error) {
	// A patch, unlike Settings, is checked when it is applied.
	var saved domain.SettingsPatch
	if _, err := readJSON(s.settingsPath, &saved); err != nil {
		return domain.DefaultSettings(), err
	}
	settings, err := domain.DefaultSettings().Apply(saved)
	if err != nil {
		return settings, fmt.Errorf("read %s: %w", s.settingsPath, err)
	}
	return settings, nil
}

func (s *Store) PatchSettings(ctx context.Context, patch domain.SettingsPatch) (domain.Settings, error) {
	s.patching.Lock()
	defer s.patching.Unlock()
	saved, err := s.LoadSettings(ctx)
	if err != nil {
		return saved, err
	}
	patched, err := saved.Apply(patch)
	if err != nil {
		return saved, err
	}
	if err := writeJSON(s.settingsPath, patched); err != nil {
		return saved, err
	}
	return patched, nil
}

func (s *Store) LoadRunInfo(context.Context) (*ports.RunInfo, error) {
	var info ports.RunInfo
	if found, err := readJSON(s.runInfoPath, &info); err != nil || !found {
		return nil, err
	}
	return &info, nil
}

func (s *Store) SaveRunInfo(_ context.Context, info ports.RunInfo) error {
	return writeJSON(s.runInfoPath, info)
}

func (s *Store) ClearRunInfo(context.Context) error {
	if err := os.Remove(s.runInfoPath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// readJSON reports whether the file exists.
func readJSON(path string, into any) (bool, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if err := json.Unmarshal(data, into); err != nil {
		return true, fmt.Errorf("read %s: %w", path, err)
	}
	return true, nil
}

// writeJSON replaces the file in one step, so a reader sees the old or the new one whole. Only the user can read it: the
// run info holds the bearer token.
func writeJSON(path string, value any) (err error) {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	temp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+".*") // made with 0600
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			os.Remove(temp.Name())
		}
	}()
	_, err = temp.Write(append(data, '\n'))
	if err == nil {
		err = temp.Sync()
	}
	if err = errors.Join(err, temp.Close()); err != nil {
		return err
	}
	return os.Rename(temp.Name(), path)
}
