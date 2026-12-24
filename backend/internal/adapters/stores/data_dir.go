// Where the files of the data folder lie, and which port the voss takes.
package stores

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
)

// defaultVossPort is the default TCP port for the voss.
const defaultVossPort = 7777

// DataPaths holds the paths of the data folder (~/.babavoss).
type DataPaths struct {
	Root              string
	BabasDir          string
	VossFile          string
	VossLogFile       string
	SettingsFile      string
	GivenFile         string
	OpenBabasFile     string
	AuditSettingsFile string
	JournalFile       string
	JournalsDir       string
	// GlobalSkillDirs hold the person's own skills. They lie in their home folder, wherever the data folder is.
	GlobalSkillDirs []string
}

// ResolveDataDir resolves the data folder from override, BABAVOSS_DATA, or ~/.babavoss.
func ResolveDataDir(override string) DataPaths {
	userHomeDir, err := os.UserHomeDir()
	if err != nil || userHomeDir == "" {
		userHomeDir = os.Getenv("HOME")
	}

	raw := strings.TrimSpace(override)
	if raw == "" {
		raw = strings.TrimSpace(os.Getenv("BABAVOSS_DATA"))
	}
	if raw == "" {
		raw = filepath.Join(userHomeDir, ".babavoss")
	}

	root := files.Abs(raw)
	configDir := filepath.Join(root, "config")
	stateDir := filepath.Join(root, "state")
	runtimeDir := filepath.Join(root, "runtime")

	return DataPaths{
		Root:              root,
		BabasDir:          filepath.Join(root, "babas"),
		VossFile:          filepath.Join(runtimeDir, "voss.json"),
		VossLogFile:       filepath.Join(runtimeDir, "voss.log"),
		SettingsFile:      filepath.Join(configDir, "settings.json"),
		GivenFile:         filepath.Join(configDir, "given.json"),
		OpenBabasFile:     filepath.Join(stateDir, "open.json"),
		AuditSettingsFile: filepath.Join(configDir, "audit.json"),
		JournalFile:       filepath.Join(stateDir, "journal.json"),
		JournalsDir:       filepath.Join(stateDir, "journals"),
		GlobalSkillDirs: []string{
			files.Abs(filepath.Join(userHomeDir, ".agents", "skills")),
			files.Abs(filepath.Join(userHomeDir, ".claude", "skills")),
		},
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
	return defaultVossPort
}
