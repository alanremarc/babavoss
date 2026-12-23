// The snapshots of a baba: one file for each, named by the gen it was taken at.
package stores

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const snapshotsDir = "snapshots"

func snapshotFile(homeDir, babaID string, gen int) string {
	return filepath.Join(BabaDir(homeDir, babaID), snapshotsDir, strconv.Itoa(gen)+".json")
}

// snapshotGens lists the gens a baba has snapshots of, the newest first. Gen only grows, so it orders them.
func snapshotGens(homeDir, babaID string) []int {
	entries, _ := os.ReadDir(filepath.Join(BabaDir(homeDir, babaID), snapshotsDir))
	var gens []int
	for _, entry := range entries {
		name, isJSON := strings.CutSuffix(entry.Name(), ".json")
		if gen, err := strconv.Atoi(name); isJSON && err == nil {
			gens = append(gens, gen)
		}
	}
	slices.Sort(gens)
	slices.Reverse(gens)
	return gens
}

// Snapshots reads the snapshots of a baba, the newest first.
func (s *FileBabaStore) Snapshots(ctx context.Context, babaID string) ([]contracts.Snapshot, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil, nil
	}
	var kept []contracts.Snapshot
	for _, gen := range snapshotGens(home, babaID) {
		path := snapshotFile(home, babaID, gen)
		var one contracts.Snapshot
		if found, err := readNamedJSON(path, &one); err != nil {
			return nil, err
		} else if !found {
			continue
		}
		if one.SchemaVersion != 1 {
			return nil, fmt.Errorf("read %s: unknown schema version %d", path, one.SchemaVersion)
		}
		one.BabaID, one.HomeDir, one.Gen = babaID, home, gen
		kept = append(kept, one)
	}
	return kept, nil
}

// SaveSnapshot keeps a snapshot under its gen, and drops the oldest ones beyond contracts.KeptSnapshots.
func (s *FileBabaStore) SaveSnapshot(ctx context.Context, snapshot contracts.Snapshot) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	home, id := snapshot.HomeDir, snapshot.BabaID
	if _, err := ensureDir(home, id); err != nil {
		return err
	}
	snapshot.SchemaVersion = 1
	if err := writeJSON(snapshotFile(home, id, snapshot.Gen), snapshot); err != nil {
		return err
	}
	gens := snapshotGens(home, id)
	var dropped []error
	for _, gen := range gens[min(len(gens), contracts.KeptSnapshots):] {
		dropped = append(dropped, files.Remove(snapshotFile(home, id, gen)))
	}
	return errors.Join(dropped...)
}
