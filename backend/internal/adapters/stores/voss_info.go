// The file by which a running voss is found: its address, process, and version.
package stores

import (
	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ReadVossInfo returns what the running voss wrote of itself, or nil when none did.
func ReadVossInfo(paths DataPaths) (*contracts.VossInfo, error) {
	var info contracts.VossInfo
	if found, err := readJSON(paths.VossFile, &info); err != nil || !found {
		return nil, err
	}
	return &info, nil
}

// WriteVossInfo says that this voss runs.
func WriteVossInfo(paths DataPaths, info contracts.VossInfo) error {
	return writeJSON(paths.VossFile, info)
}

// RemoveVossInfo says that no voss runs any more.
func RemoveVossInfo(paths DataPaths) error {
	return files.Remove(paths.VossFile)
}
