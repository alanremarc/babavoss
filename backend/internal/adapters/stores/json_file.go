// How the stores read and write their JSON files.
package stores

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
)

// readJSON fills into from a file. It reports false when the file does not exist.
func readJSON(path string, into any) (bool, error) {
	raw, err := files.Read(path)
	if err != nil || raw == nil {
		return false, err
	}
	return true, json.Unmarshal(raw, into)
}

// readNamedJSON is readJSON with the file named in every error, for files a person may have to look for.
func readNamedJSON(path string, into any) (bool, error) {
	found, err := readJSON(path, into)
	if unread := (*fs.PathError)(nil); err != nil && !errors.As(err, &unread) {
		return false, fmt.Errorf("read %s: %w", path, err)
	}
	return found, err
}

// writeJSON writes a file as people and git read it best: indented, with a newline at the end.
func writeJSON(path string, content any) error {
	raw, err := indentJSON(content)
	if err != nil {
		return err
	}
	return files.WriteAtomic(path, raw)
}

func indentJSON(content any) ([]byte, error) {
	raw, err := json.MarshalIndent(content, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(raw, '\n'), nil
}
