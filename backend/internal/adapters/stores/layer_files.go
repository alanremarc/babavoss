// Where the files of the three settings layers lie, for each kind of settings.
package stores

import (
	"fmt"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// layerFiles is one kind of settings: its file for the person, and the name of its file in a home.
type layerFiles struct {
	person string
	inHome string
	// called names the kind in errors.
	called string
}

func (l layerFiles) homeFile(homeDir, suffix string) string {
	return filepath.Join(files.Abs(homeDir), ".baba", l.inHome+suffix)
}

func (l layerFiles) file(layer contracts.ConfigLayer, homeDir string) (string, error) {
	switch layer {
	case contracts.LayerPerson:
		return l.person, nil
	case contracts.LayerHome, contracts.LayerLocal:
		if strings.TrimSpace(homeDir) == "" {
			return "", fmt.Errorf("home directory is required for %q %s layer", layer, l.called)
		}
		if layer == contracts.LayerLocal {
			return l.homeFile(homeDir, ".local.json"), nil
		}
		return l.homeFile(homeDir, ".json"), nil
	default:
		return "", fmt.Errorf("unknown %s layer %q", l.called, layer)
	}
}

// LayerFiles returns the file of each layer. Without a home there is only the person's.
func (l layerFiles) LayerFiles(homeDir string) contracts.LayerFiles {
	out := contracts.LayerFiles{Person: l.person}
	if strings.TrimSpace(homeDir) != "" {
		out.Home = l.homeFile(homeDir, ".json")
		out.Local = l.homeFile(homeDir, ".local.json")
	}
	return out
}

// read fills into from the file of a layer. Outside a home, the layers of a home hold nothing.
func (l layerFiles) read(layer contracts.ConfigLayer, homeDir string, into any) error {
	if layer != contracts.LayerPerson && strings.TrimSpace(homeDir) == "" {
		return nil
	}
	path, err := l.file(layer, homeDir)
	if err != nil {
		return err
	}
	_, err = readJSON(path, into)
	return err
}
