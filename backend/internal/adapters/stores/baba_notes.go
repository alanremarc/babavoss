// What the voss notes beside a baba's state: the code it refused, and which voss runs it.
package stores

import (
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	claimFile        = "runtime.json"
	failedUpdateFile = "update-failed.json"
)

// writeNote writes a small file of the voss beside the state, or removes it when there is nothing to note.
func (s *FileBabaStore) writeNote(babaID, file string, note any, clear bool) error {
	path := filepath.Join(s.babaDir(babaID), file)
	if clear {
		return files.Remove(path)
	}
	if _, err := s.ensureDir(babaID); err != nil {
		return err
	}
	return writeJSON(path, note)
}

// FailedUpdate names the blueprint code the baba last refused, or nil.
func (s *FileBabaStore) FailedUpdate(babaID string) *contracts.FailedUpdate {
	var failed contracts.FailedUpdate
	if found, err := readNamedJSON(filepath.Join(s.babaDir(babaID), failedUpdateFile), &failed); err != nil || !found {
		return nil
	}
	return &failed
}

// SetFailedUpdate notes refused code, or clears the note when failed is nil.
func (s *FileBabaStore) SetFailedUpdate(babaID string, failed *contracts.FailedUpdate) error {
	return s.writeNote(babaID, failedUpdateFile, failed, failed == nil)
}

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
	return s.writeNote(babaID, claimFile, claim, claim == nil)
}
