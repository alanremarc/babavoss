// Runtime home path resolution, legacy ~/.surface migration, daemon port resolution, and crash-safe atomic file writer for BABAVOSS_HOME.
package stores

import (
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// DefaultDaemonPort is the default TCP port for the Baba Studio host daemon.
const DefaultDaemonPort = 7777

// SurfaceHomePaths holds all resolved runtime paths under BABAVOSS_HOME (~/.babavoss).
type SurfaceHomePaths struct {
	Root              string
	ConfigDir         string
	StateDir          string
	RuntimeDir        string
	LogsDir           string
	CacheDir          string
	LiveCacheDir      string
	DaemonFile        string
	DaemonLogFile     string
	PermissionsFile   string
	SettingsFile      string
	ProjectsFile      string
	OpenTasksFile     string
	SavesDir          string
	SnapshotsDir      string
	AuditDir          string
	AuditSettingsFile string
	JournalFile       string
	GlobalSkillsDir   string
	GlobalSkillDirs   []string
	IsDefaultHome     bool
}

func absPath(p string) string {
	abs, err := filepath.Abs(p)
	if err != nil {
		return filepath.Clean(p)
	}
	return abs
}

// ResolveSurfaceHome resolves runtime paths from override, BABAVOSS_HOME, SURFACE_HOME, or ~/.babavoss.
func ResolveSurfaceHome(override string) SurfaceHomePaths {
	homeDir, err := os.UserHomeDir()
	if err != nil || homeDir == "" {
		homeDir = os.Getenv("HOME")
	}
	defaultRoot := absPath(filepath.Join(homeDir, ".babavoss"))

	raw := strings.TrimSpace(override)
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("BABAVOSS_HOME"))
	}
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("SURFACE_HOME"))
	}
	if raw == "" {
		raw = defaultRoot
	}

	root := absPath(raw)
	isDefault := root == defaultRoot
	configDir := filepath.Join(root, "config")
	stateDir := filepath.Join(root, "state")
	tasksDir := filepath.Join(stateDir, "tasks")
	runtimeDir := filepath.Join(root, "runtime")
	logsDir := filepath.Join(runtimeDir, "logs")
	cacheDir := filepath.Join(root, "cache")
	globalSkillsDir := filepath.Join(root, "skills")

	var globalSkillDirs []string
	if isDefault {
		globalSkillDirs = []string{
			filepath.Join(homeDir, ".agents", "skills"),
			filepath.Join(homeDir, ".claude", "skills"),
		}
	} else {
		globalSkillDirs = []string{globalSkillsDir}
	}

	return SurfaceHomePaths{
		Root:              root,
		ConfigDir:         configDir,
		StateDir:          stateDir,
		RuntimeDir:        runtimeDir,
		LogsDir:           logsDir,
		CacheDir:          cacheDir,
		LiveCacheDir:      filepath.Join(cacheDir, "live"),
		DaemonFile:        filepath.Join(runtimeDir, "daemon.json"),
		DaemonLogFile:     filepath.Join(logsDir, "daemon.log"),
		PermissionsFile:   filepath.Join(configDir, "permissions.json"),
		SettingsFile:      filepath.Join(configDir, "settings.json"),
		ProjectsFile:      filepath.Join(configDir, "projects.json"),
		OpenTasksFile:     filepath.Join(tasksDir, "open.json"),
		SavesDir:          filepath.Join(tasksDir, "saves"),
		SnapshotsDir:      filepath.Join(tasksDir, "snapshots"),
		AuditDir:          filepath.Join(stateDir, "audit"),
		AuditSettingsFile: filepath.Join(configDir, "audit.json"),
		JournalFile:       filepath.Join(stateDir, "journal.json"),
		GlobalSkillsDir:   globalSkillsDir,
		GlobalSkillDirs:   globalSkillDirs,
		IsDefaultHome:     isDefault,
	}
}

// MigrateLegacyHome performs a one-time, non-destructive migration from legacy ~/.surface
// into ~/.babavoss when using the default home and neither config/ nor state/ exists yet.
func MigrateLegacyHome(paths SurfaceHomePaths) error {
	if !paths.IsDefaultHome {
		return nil
	}
	if _, err := os.Stat(paths.ConfigDir); err == nil {
		return nil
	}
	if _, err := os.Stat(paths.StateDir); err == nil {
		return nil
	}

	legacyRoot := filepath.Join(filepath.Dir(paths.Root), ".surface")
	info, err := os.Stat(legacyRoot)
	if err != nil || !info.IsDir() {
		return nil
	}

	filePairs := [][2]string{
		{filepath.Join(legacyRoot, "settings.json"), paths.SettingsFile},
		{filepath.Join(legacyRoot, "permissions.json"), paths.PermissionsFile},
		{filepath.Join(legacyRoot, "audit.json"), paths.AuditSettingsFile},
		{filepath.Join(legacyRoot, "projects.json"), paths.ProjectsFile},
		{filepath.Join(legacyRoot, "open-tasks.json"), paths.OpenTasksFile},
		{filepath.Join(legacyRoot, "journal.json"), paths.JournalFile},
	}
	for _, pair := range filePairs {
		if err := copyFileIfMissing(pair[0], pair[1]); err != nil {
			return err
		}
	}

	dirPairs := [][2]string{
		{filepath.Join(legacyRoot, "saves"), paths.SavesDir},
		{filepath.Join(legacyRoot, "snapshots"), paths.SnapshotsDir},
		{filepath.Join(legacyRoot, "audit"), paths.AuditDir},
		{filepath.Join(legacyRoot, "skills"), paths.GlobalSkillsDir},
	}
	for _, pair := range dirPairs {
		if err := copyDirIfMissing(pair[0], pair[1]); err != nil {
			return err
		}
	}
	return nil
}

func copyFileIfMissing(src, dst string) error {
	srcInfo, err := os.Stat(src)
	if err != nil || srcInfo.IsDir() {
		return nil
	}
	if _, err := os.Stat(dst); err == nil {
		return nil
	}
	data, err := os.ReadFile(src)
	if err != nil {
		return fmt.Errorf("read legacy file %q: %w", src, err)
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return fmt.Errorf("create dir for %q: %w", dst, err)
	}
	mode := srcInfo.Mode().Perm()
	if mode == 0 {
		mode = 0o600
	}
	if err := os.WriteFile(dst, data, mode); err != nil {
		return fmt.Errorf("write migrated file %q: %w", dst, err)
	}
	return nil
}

func copyDirIfMissing(srcDir, dstDir string) error {
	srcInfo, err := os.Stat(srcDir)
	if err != nil || !srcInfo.IsDir() {
		return nil
	}
	return filepath.WalkDir(srcDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(srcDir, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dstDir, rel)
		if d.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		return copyFileIfMissing(path, target)
	})
}

// ResolveDaemonPort returns override when set, else valid BABAVOSS_PORT or SURFACE_PORT (0..65535), else 7777.
func ResolveDaemonPort(override *int) int {
	if override != nil {
		return *override
	}
	envPort := strings.TrimSpace(os.Getenv("BABAVOSS_PORT"))
	if envPort == "" {
		envPort = strings.TrimSpace(os.Getenv("SURFACE_PORT"))
	}
	if envPort != "" {
		parsed, err := strconv.Atoi(envPort)
		if err == nil && parsed >= 0 && parsed <= 65535 {
			return parsed
		}
	}
	return DefaultDaemonPort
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
