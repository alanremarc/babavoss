// What the voss notes beside a baba's state: which voss runs it.
package stores

import (
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const claimFile = "runtime.json"

// Claim reads which voss runs a baba, or nil. Whether that voss still lives is for the reader to find out.
func (s *FileBabaStore) Claim(babaID string) *contracts.RuntimeClaim {
	var claim contracts.RuntimeClaim
	if found, err := readNamedJSON(filepath.Join(s.babaDir(babaID), claimFile), &claim); err != nil || !found {
		return nil
	}
	return &claim
}

// SetClaim writes the voss that runs a baba, or frees the baba when claim is nil.
func (s *FileBabaStore) SetClaim(babaID string, claim *contracts.RuntimeClaim) error {
	path := filepath.Join(s.babaDir(babaID), claimFile)
	if claim == nil {
		return files.Remove(path)
	}
	if _, err := s.ensureDir(babaID); err != nil {
		return err
	}
	return writeJSON(path, claim)
}
