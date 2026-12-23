// Where the files of the data folder lie, which port the voss takes, and how a file is written so that a crash cannot break it.
package stores

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// DefaultVossPort is the default TCP port for the voss.
const DefaultVossPort = 7777

// DataPaths holds the paths of the data folder (~/.babavoss).
type DataPaths struct {
	Root              string
	ConfigDir         string
	StateDir          string
	RuntimeDir        string
	VossFile          string
	VossLogFile       string
	SettingsFile      string
	HomesFile         string
	OpenBabasFile     string
	AuditDir          string
	AuditSettingsFile string
	JournalFile       string
	JournalsDir       string
	GlobalSkillsDir   string
	GlobalSkillDirs   []string
	IsDefaultDataDir  bool
}

func absPath(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		return filepath.Clean(p)
	}
	return abs
}

// ResolveDataDir resolves the data folder from override, BABAVOSS_DATA, or ~/.babavoss.
func ResolveDataDir(override string) DataPaths {
	userHomeDir, err := os.UserHomeDir()
	if err != nil || userHomeDir == "" {
		userHomeDir = os.Getenv("HOME")
	}
	defaultRoot := absPath(filepath.Join(userHomeDir, ".babavoss"))

	raw := strings.TrimSpace(override)
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("BABAVOSS_DATA"))
	}
	if raw == "" {
		raw = defaultRoot
	}

	root := absPath(raw)
	isDefault := root == defaultRoot
	configDir := filepath.Join(root, "config")
	stateDir := filepath.Join(root, "state")
	runtimeDir := filepath.Join(root, "runtime")
	globalSkillsDir := filepath.Join(root, "skills")

	var globalSkillDirs []string
	if isDefault {
		globalSkillDirs = []string{
			filepath.Join(userHomeDir, ".agents", "skills"),
			filepath.Join(userHomeDir, ".claude", "skills"),
		}
	} else {
		globalSkillDirs = []string{globalSkillsDir}
	}

	return DataPaths{
		Root:              root,
		ConfigDir:         configDir,
		StateDir:          stateDir,
		RuntimeDir:        runtimeDir,
		VossFile:          filepath.Join(runtimeDir, "voss.json"),
		VossLogFile:       filepath.Join(runtimeDir, "voss.log"),
		SettingsFile:      filepath.Join(configDir, "settings.json"),
		HomesFile:         filepath.Join(configDir, "homes.json"),
		OpenBabasFile:     filepath.Join(stateDir, "open.json"),
		AuditDir:          filepath.Join(stateDir, "audit"),
		AuditSettingsFile: filepath.Join(configDir, "audit.json"),
		JournalFile:       filepath.Join(stateDir, "journal.json"),
		JournalsDir:       filepath.Join(stateDir, "journals"),
		GlobalSkillsDir:   globalSkillsDir,
		GlobalSkillDirs:   globalSkillDirs,
		IsDefaultDataDir:  isDefault,
	}
}

// ResolveVossPort returns override when set, else a valid BABAVOSS_PORT (0..65535), else 7777.
func ResolveVossPort(override *int) int {
	if override != nil {
		return *override
	}
	envPort := strings.TrimSpace(os.Getenv("BABAVOSS_PORT"))
	if envPort != "" {
		parsed, err := strconv.Atoi(envPort)
		if err == nil && parsed >= 0 && parsed <= 65535 {
			return parsed
		}
	}
	return DefaultVossPort
}

// WriteFileAtomic writes content to a sibling 0600 temp file, fsyncs, and atomically renames into place.
func WriteFileAtomic(path string, content []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create parent directory %q: %w", dir, err)
	}

	tmp, err := os.CreateTemp(dir, filepath.Base(path)+".tmp.*")
	if err != nil {
		return fmt.Errorf("create temp file in %q: %w", dir, err)
	}
	tmpPath := tmp.Name()
	closed := false

	cleanup := func() {
		if !closed {
			_ = tmp.Close()
		}
		_ = os.Remove(tmpPath)
	}

	if err := tmp.Chmod(0o600); err != nil {
		cleanup()
		return fmt.Errorf("chmod temp file %q: %w", tmpPath, err)
	}

	if _, err := tmp.Write(content); err != nil {
		cleanup()
		return fmt.Errorf("write temp file %q: %w", tmpPath, err)
	}

	if err := tmp.Sync(); err != nil {
		cleanup()
		return fmt.Errorf("sync temp file %q: %w", tmpPath, err)
	}

	if err := tmp.Close(); err != nil {
		closed = true
		_ = os.Remove(tmpPath)
		return fmt.Errorf("close temp file %q: %w", tmpPath, err)
	}
	closed = true

	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("rename temp file %q to %q: %w", tmpPath, path, err)
	}

	return nil
}
