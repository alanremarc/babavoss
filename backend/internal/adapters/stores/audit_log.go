// FileAuditLog: what happened in each baba, as one line of JSON per event.
package stores

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.AuditLog = (*FileAuditLog)(nil)

const logFile = "log.jsonl"

// FileAuditLog keeps the log of each baba in the baba's own folder.
type FileAuditLog struct {
	mu  sync.Mutex
	dir string
}

// NewFileAuditLog creates a log beside the babas at paths.
func NewFileAuditLog(paths DataPaths) *FileAuditLog {
	return &FileAuditLog{dir: paths.BabasDir}
}

func (s *FileAuditLog) logPath(babaID string) string {
	return filepath.Join(s.dir, babaID, logFile)
}

// Append writes one line for event.BabaID. A baba that has no folder is gone or never kept, and what happens to it still
// must not bring one back.
func (s *FileAuditLog) Append(ctx context.Context, event contracts.AuditEvent) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	line, err := json.Marshal(event)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := os.OpenFile(s.logPath(event.BabaID), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = f.Write(append(line, '\n'))
	return errors.Join(err, f.Close())
}

func (s *FileAuditLog) readFileLines(filePath string) ([]contracts.AuditEvent, error) {
	raw, err := files.Read(filePath)
	if err != nil {
		return nil, err
	}

	lines := strings.Split(string(raw), "\n")
	events := make([]contracts.AuditEvent, 0, len(lines))
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		var ev contracts.AuditEvent
		if err := json.Unmarshal([]byte(trimmed), &ev); err != nil {
			// Ignore trailing partial line if a crash occurred mid-append.
			continue
		}
		if !slices.Contains(auditKinds, ev.Kind) {
			continue
		}
		events = append(events, ev)
	}
	return events, nil
}

// auditKinds are the kinds that are read. A log may hold lines of an older voss.
var auditKinds = []contracts.AuditEventKind{contracts.AuditKindView, contracts.AuditKindAct, contracts.AuditKindCall, contracts.AuditKindBaba}

// Read returns audit events for babaID, or all events across babas sorted by timestamp when babaID is empty.
func (s *FileAuditLog) Read(ctx context.Context, babaID string) ([]contracts.AuditEvent, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if babaID != "" {
		return s.readFileLines(s.logPath(babaID))
	}

	entries, err := os.ReadDir(s.dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.AuditEvent{}, nil
		}
		return nil, err
	}

	all := make([]contracts.AuditEvent, 0)
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		rows, err := s.readFileLines(s.logPath(entry.Name()))
		if err != nil {
			return nil, err
		}
		all = append(all, rows...)
	}

	sort.SliceStable(all, func(i, j int) bool {
		return all[i].TS < all[j].TS
	})

	return all, nil
}
