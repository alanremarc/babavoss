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
func writeNote(homeDir, babaID, file string, note any, clear bool) error {
	path := filepath.Join(BabaDir(homeDir, babaID), file)
	if clear {
		return files.Remove(path)
	}
	if _, err := ensureDir(homeDir, babaID); err != nil {
		return err
	}
	return writeJSON(path, note)
}

// FailedUpdate names the blueprint code the baba last refused, or nil.
func (s *FileBabaStore) FailedUpdate(homeDir, babaID string) *contracts.FailedUpdate {
	var failed contracts.FailedUpdate
	if found, err := readNamedJSON(filepath.Join(BabaDir(homeDir, babaID), failedUpdateFile), &failed); err != nil || !found {
		return nil
	}
	return &failed
}

// SetFailedUpdate notes refused code, or clears the note when failed is nil.
func (s *FileBabaStore) SetFailedUpdate(homeDir, babaID string, failed *contracts.FailedUpdate) error {
	return writeNote(homeDir, babaID, failedUpdateFile, failed, failed == nil)
}

// Claim reads which voss runs a baba, or nil. Whether that voss still lives is for the reader to find out.
func (s *FileBabaStore) Claim(homeDir, babaID string) *contracts.RuntimeClaim {
	var claim contracts.RuntimeClaim
	if found, err := readNamedJSON(filepath.Join(BabaDir(homeDir, babaID), claimFile), &claim); err != nil || !found {
		return nil
	}
	return &claim
}

// SetClaim writes the voss that runs a baba, or frees the baba when claim is nil.
func (s *FileBabaStore) SetClaim(homeDir, babaID string, claim *contracts.RuntimeClaim) error {
	return writeNote(homeDir, babaID, claimFile, claim, claim == nil)
}
