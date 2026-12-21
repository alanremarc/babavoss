// File-backed SaveStore, PermissionStore, SettingsStore, AuditSettingsStore, ProjectStore, AuditLog, and DaemonInfo adapters.
package stores

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var (
	_ contracts.SaveStore       = (*FileSaveStore)(nil)
	_ contracts.SnapshotStore   = (*FileSnapshotStore)(nil)
	_ contracts.PermissionStore = (*FilePermissionStore)(nil)
	_ contracts.SettingsStore   = (*FileSettingsStore)(nil)
	_ contracts.ProjectStore    = (*FileProjectStore)(nil)
	_ contracts.AuditLog        = (*FileAuditLog)(nil)
)

var (
	nonSlugCharsRe = regexp.MustCompile(`[^a-z0-9-]+`)
	edgeDashesRe   = regexp.MustCompile(`^-+|-+$`)
)

const isoMillisFormat = "2006-01-02T15:04:05.000Z"

// ProjectConfigFile resolves <projectDir>/.baba/<kind>.json or <kind>.local.json.
func ProjectConfigFile(projectDir, kind string, layer contracts.ConfigLayer) string {
	filename := kind + ".json"
	if layer == contracts.LayerLocal {
		filename = kind + ".local.json"
	}
	return filepath.Join(absPath(projectDir), ".baba", filename)
}

func checkCtx(ctx context.Context) error {
	if ctx == nil {
		return nil
	}
	return ctx.Err()
}

func marshalIndentedLine(v any) ([]byte, error) {
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return nil, err
	}
	return append(data, '\n'), nil
}

// --- FileSaveStore ---

// FileSaveStore persists per-task auto-checkpoints at saves/<taskId>.save.json.
type FileSaveStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileSaveStore creates a FileSaveStore rooted at paths.SavesDir.
func NewFileSaveStore(paths SurfaceHomePaths) *FileSaveStore {
	return &FileSaveStore{paths: paths}
}

// SavePath returns the checkpoint file path for taskID.
func (s *FileSaveStore) SavePath(taskID string) string {
	return filepath.Join(s.paths.SavesDir, taskID+".save.json")
}

type rawSaveEnvelope struct {
	SchemaVersion *int    `json:"schemaVersion"`
	TaskID        *string `json:"taskId"`
	// Checkpoints written before pages were renamed to tasks carry the id as pageId.
	LegacyPageID *string `json:"pageId"`
	Skill        string  `json:"skill"`
	Title        string  `json:"title,omitempty"`
	ProjectDir   string  `json:"projectDir"`
	Gen          *int    `json:"gen"`
	SavedAt      string  `json:"savedAt"`
	State        any     `json:"state"`
}

func (s *FileSaveStore) loadUnlocked(taskID string) (*contracts.SaveEnvelope, error) {
	rawBytes, err := os.ReadFile(s.SavePath(taskID))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}

	var parsed rawSaveEnvelope
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, err
	}

	if parsed.TaskID == nil {
		parsed.TaskID = parsed.LegacyPageID
	}
	if parsed.SchemaVersion == nil || *parsed.SchemaVersion != 1 || parsed.Gen == nil || parsed.TaskID == nil {
		return nil, nil
	}

	return &contracts.SaveEnvelope{
		SchemaVersion: 1,
		TaskID:        *parsed.TaskID,
		Skill:         parsed.Skill,
		Title:         parsed.Title,
		ProjectDir:    parsed.ProjectDir,
		Gen:           *parsed.Gen,
		SavedAt:       parsed.SavedAt,
		State:         parsed.State,
	}, nil
}

// Load reads a task checkpoint or returns (nil, nil) if absent or schema-invalid.
func (s *FileSaveStore) Load(ctx context.Context, taskID string) (*contracts.SaveEnvelope, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadUnlocked(taskID)
}

// Save atomically writes a task checkpoint.
func (s *FileSaveStore) Save(ctx context.Context, envelope contracts.SaveEnvelope) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := marshalIndentedLine(envelope)
	if err != nil {
		return err
	}
	return WriteFileAtomic(s.SavePath(envelope.TaskID), data)
}

// List returns all valid checkpoints sorted by savedAt descending, then taskId ascending.
func (s *FileSaveStore) List(ctx context.Context) ([]contracts.SaveEnvelope, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := os.ReadDir(s.paths.SavesDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.SaveEnvelope{}, nil
		}
		return nil, err
	}

	envelopes := make([]contracts.SaveEnvelope, 0, len(entries))
	const suffix = ".save.json"

	for _, entry := range entries {
		if !entry.Type().IsRegular() || !strings.HasSuffix(entry.Name(), suffix) {
			continue
		}
		taskID := strings.TrimSuffix(entry.Name(), suffix)
		env, err := s.loadUnlocked(taskID)
		if err != nil || env == nil {
			continue
		}
		envelopes = append(envelopes, *env)
	}

	sort.Slice(envelopes, func(i, j int) bool {
		if envelopes[i].SavedAt != envelopes[j].SavedAt {
			return envelopes[i].SavedAt > envelopes[j].SavedAt
		}
		return envelopes[i].TaskID < envelopes[j].TaskID
	})

	return envelopes, nil
}

// Remove deletes a task checkpoint if it exists.
func (s *FileSaveStore) Remove(ctx context.Context, taskID string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	err := os.Remove(s.SavePath(taskID))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// --- FileSnapshotStore ---

const (
	maxAutoSnapshotsPerTask = 20
	snapshotFileSuffix      = ".snapshot.json"
)

// FileSnapshotStore persists manual and auto snapshots at snapshots/<taskId>/<snapshotId>.snapshot.json.
type FileSnapshotStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileSnapshotStore creates a FileSnapshotStore rooted at paths.SnapshotsDir.
func NewFileSnapshotStore(paths SurfaceHomePaths) *FileSnapshotStore {
	return &FileSnapshotStore{paths: paths}
}

func (s *FileSnapshotStore) taskDir(taskID string) (string, error) {
	if !core.IsValidSlug(taskID) {
		return "", fmt.Errorf("invalid taskId %q", taskID)
	}
	return filepath.Join(s.paths.SnapshotsDir, taskID), nil
}

func (s *FileSnapshotStore) snapshotPath(taskID, snapshotID string) (string, error) {
	if !core.IsValidSlug(snapshotID) {
		return "", fmt.Errorf("invalid snapshotId %q", snapshotID)
	}
	dir, err := s.taskDir(taskID)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, snapshotID+snapshotFileSuffix), nil
}

func generateSnapshotID(now time.Time) string {
	var buf [2]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return fmt.Sprintf("snap-%s-%04x", now.UTC().Format("20060102-150405"), uint16(now.UnixNano()))
	}
	return fmt.Sprintf("snap-%s-%s", now.UTC().Format("20060102-150405"), hex.EncodeToString(buf[:]))
}

func (s *FileSnapshotStore) loadUnlocked(taskID, snapshotID string) (*contracts.TaskSnapshotFile, error) {
	path, err := s.snapshotPath(taskID, snapshotID)
	if err != nil {
		return nil, err
	}
	rawBytes, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var parsed contracts.TaskSnapshotFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, nil
	}
	if parsed.SchemaVersion != 1 || parsed.Meta.ID == "" || parsed.Meta.TaskID == "" {
		return nil, nil
	}
	return &parsed, nil
}

func (s *FileSnapshotStore) listUnlocked(taskID string) ([]contracts.TaskSnapshotMeta, error) {
	dir, err := s.taskDir(taskID)
	if err != nil {
		return nil, err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.TaskSnapshotMeta{}, nil
		}
		return nil, err
	}

	out := make([]contracts.TaskSnapshotMeta, 0, len(entries))
	for _, entry := range entries {
		if !entry.Type().IsRegular() || !strings.HasSuffix(entry.Name(), snapshotFileSuffix) {
			continue
		}
		snapID := strings.TrimSuffix(entry.Name(), snapshotFileSuffix)
		file, err := s.loadUnlocked(taskID, snapID)
		if err != nil || file == nil {
			continue
		}
		out = append(out, file.Meta)
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].CreatedAt != out[j].CreatedAt {
			return out[i].CreatedAt > out[j].CreatedAt
		}
		return out[i].ID > out[j].ID
	})

	return out, nil
}

// Save atomically persists a snapshot, deduping identical latest auto-snapshots and capping auto-snapshots at 20.
func (s *FileSnapshotStore) Save(ctx context.Context, snap contracts.TaskSnapshotFile) (contracts.TaskSnapshotMeta, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, err := s.taskDir(snap.Meta.TaskID); err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}

	now := time.Now().UTC()
	if snap.Meta.ID == "" {
		snap.Meta.ID = generateSnapshotID(now)
	}
	if !core.IsValidSlug(snap.Meta.ID) {
		return contracts.TaskSnapshotMeta{}, fmt.Errorf("invalid snapshotId %q", snap.Meta.ID)
	}
	if snap.Meta.CreatedAt == "" {
		snap.Meta.CreatedAt = now.Format(isoMillisFormat)
	}
	snap.SchemaVersion = 1

	existing, err := s.listUnlocked(snap.Meta.TaskID)
	if err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}

	if snap.Meta.Auto && len(existing) > 0 {
		latest, loadErr := s.loadUnlocked(snap.Meta.TaskID, existing[0].ID)
		if loadErr == nil && latest != nil {
			curJSON, curErr := json.Marshal(snap.State)
			prevJSON, prevErr := json.Marshal(latest.State)
			if curErr == nil && prevErr == nil && string(curJSON) == string(prevJSON) {
				return latest.Meta, nil
			}
		}
	}

	path, err := s.snapshotPath(snap.Meta.TaskID, snap.Meta.ID)
	if err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}
	data, err := marshalIndentedLine(snap)
	if err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}
	if err := WriteFileAtomic(path, data); err != nil {
		return contracts.TaskSnapshotMeta{}, err
	}

	if snap.Meta.Auto {
		updated, listErr := s.listUnlocked(snap.Meta.TaskID)
		if listErr == nil {
			autoSeen := 0
			for _, meta := range updated {
				if !meta.Auto {
					continue
				}
				autoSeen++
				if autoSeen > maxAutoSnapshotsPerTask {
					if oldPath, pathErr := s.snapshotPath(snap.Meta.TaskID, meta.ID); pathErr == nil {
						_ = os.Remove(oldPath)
					}
				}
			}
		}
	}

	return snap.Meta, nil
}

// Load reads one snapshot file by (taskID, snapshotID), returning (nil, nil) when missing.
func (s *FileSnapshotStore) Load(ctx context.Context, taskID, snapshotID string) (*contracts.TaskSnapshotFile, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadUnlocked(taskID, snapshotID)
}

// List returns snapshot metadata for taskID sorted newest-first.
func (s *FileSnapshotStore) List(ctx context.Context, taskID string) ([]contracts.TaskSnapshotMeta, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.listUnlocked(taskID)
}

// Count returns the number of snapshots stored for taskID.
func (s *FileSnapshotStore) Count(ctx context.Context, taskID string) (int, error) {
	list, err := s.List(ctx, taskID)
	if err != nil {
		return 0, err
	}
	return len(list), nil
}

// Remove deletes one snapshot file for taskID.
func (s *FileSnapshotStore) Remove(ctx context.Context, taskID, snapshotID string) (bool, error) {
	if err := checkCtx(ctx); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := s.snapshotPath(taskID, snapshotID)
	if err != nil {
		return false, err
	}
	if err := os.Remove(path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return false, nil
		}
		return false, err
	}
	return true, nil
}

// RemoveAll removes all snapshots for taskID.
func (s *FileSnapshotStore) RemoveAll(ctx context.Context, taskID string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	dir, err := s.taskDir(taskID)
	if err != nil {
		return err
	}
	if err := os.RemoveAll(dir); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	return nil
}

// --- FilePermissionStore ---

// FilePermissionStore reads and writes human-approved grants across user, project, and local layers.
type FilePermissionStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFilePermissionStore creates a FilePermissionStore backed by paths and project .baba files.
func NewFilePermissionStore(paths SurfaceHomePaths) *FilePermissionStore {
	return &FilePermissionStore{paths: paths}
}

func (s *FilePermissionStore) fileForLayer(layer contracts.ConfigLayer, projectDir string) (string, error) {
	switch layer {
	case contracts.LayerUser:
		return s.paths.PermissionsFile, nil
	case contracts.LayerProject, contracts.LayerLocal:
		if strings.TrimSpace(projectDir) == "" {
			return "", fmt.Errorf("project directory is required for %q permission layer", layer)
		}
		return ProjectConfigFile(projectDir, "permissions", layer), nil
	default:
		return "", fmt.Errorf("unknown permission layer %q", layer)
	}
}

// LayerFiles returns the backing file paths for user, and optionally project and local layers.
func (s *FilePermissionStore) LayerFiles(projectDir string) contracts.LayerFiles {
	files := contracts.LayerFiles{
		User: s.paths.PermissionsFile,
	}
	if strings.TrimSpace(projectDir) != "" {
		files.Project = ProjectConfigFile(projectDir, "permissions", contracts.LayerProject)
		files.Local = ProjectConfigFile(projectDir, "permissions", contracts.LayerLocal)
	}
	return files
}

func emptyPermissionsData() contracts.PermissionStoreData {
	return contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        make(map[string]contracts.PermissionGrant),
	}
}

func (s *FilePermissionStore) readPermissionsFile(filePath string) (contracts.PermissionStoreData, error) {
	rawBytes, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return emptyPermissionsData(), nil
		}
		return emptyPermissionsData(), err
	}

	var parsed contracts.PermissionStoreData
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return emptyPermissionsData(), err
	}

	if parsed.SchemaVersion == 1 && parsed.Grants != nil {
		return parsed, nil
	}

	return emptyPermissionsData(), nil
}

// Load reads the user-layer permissions file.
func (s *FilePermissionStore) Load(ctx context.Context) (contracts.PermissionStoreData, error) {
	if err := checkCtx(ctx); err != nil {
		return emptyPermissionsData(), err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readPermissionsFile(s.paths.PermissionsFile)
}

// LoadLayer reads permissions for the specified config layer.
func (s *FilePermissionStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, projectDir string) (contracts.PermissionStoreData, error) {
	if err := checkCtx(ctx); err != nil {
		return emptyPermissionsData(), err
	}
	if layer != contracts.LayerUser && strings.TrimSpace(projectDir) == "" {
		return emptyPermissionsData(), nil
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return emptyPermissionsData(), err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readPermissionsFile(filePath)
}

// Save atomically writes the user-layer permissions file.
func (s *FilePermissionStore) Save(ctx context.Context, data contracts.PermissionStoreData) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if data.SchemaVersion == 0 {
		data.SchemaVersion = 1
	}
	if data.Grants == nil {
		data.Grants = make(map[string]contracts.PermissionGrant)
	}
	bytes, err := marshalIndentedLine(data)
	if err != nil {
		return err
	}
	return WriteFileAtomic(s.paths.PermissionsFile, bytes)
}

// GetGrant returns the user-layer grant for skill, or nil if none exists.
func (s *FilePermissionStore) GetGrant(ctx context.Context, skill string) (*contracts.PermissionGrant, error) {
	data, err := s.Load(ctx)
	if err != nil {
		return nil, err
	}
	grant, ok := data.Grants[skill]
	if !ok {
		return nil, nil
	}
	cp := grant
	return &cp, nil
}

// SetGrant sets a skill grant in the user layer.
func (s *FilePermissionStore) SetGrant(ctx context.Context, skill string, grant contracts.PermissionGrant) error {
	return s.SetLayerGrant(ctx, contracts.LayerUser, skill, grant, "")
}

// SetLayerGrant sets a skill grant in the specified layer and writes atomically.
func (s *FilePermissionStore) SetLayerGrant(ctx context.Context, layer contracts.ConfigLayer, skill string, grant contracts.PermissionGrant, projectDir string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := s.readPermissionsFile(filePath)
	if err != nil {
		return err
	}
	nextGrants := make(map[string]contracts.PermissionGrant, len(data.Grants)+1)
	for k, v := range data.Grants {
		nextGrants[k] = v
	}
	nextGrants[skill] = grant

	next := contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        nextGrants,
	}
	bytes, err := marshalIndentedLine(next)
	if err != nil {
		return err
	}
	return WriteFileAtomic(filePath, bytes)
}

// RevokeGrant deletes a skill grant from the user layer.
func (s *FilePermissionStore) RevokeGrant(ctx context.Context, skill string) error {
	return s.DeleteLayerGrant(ctx, contracts.LayerUser, skill, "")
}

// DeleteLayerGrant removes a skill entry from the specified layer and writes atomically.
func (s *FilePermissionStore) DeleteLayerGrant(ctx context.Context, layer contracts.ConfigLayer, skill string, projectDir string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := s.readPermissionsFile(filePath)
	if err != nil {
		return err
	}
	rest := make(map[string]contracts.PermissionGrant, len(data.Grants))
	for k, v := range data.Grants {
		if k != skill {
			rest[k] = v
		}
	}
	next := contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        rest,
	}
	bytes, err := marshalIndentedLine(next)
	if err != nil {
		return err
	}
	return WriteFileAtomic(filePath, bytes)
}

// --- FileAuditLog ---

// FileAuditLog persists append-only per-task audit events at audit/<taskId>.jsonl.
type FileAuditLog struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileAuditLog creates a FileAuditLog rooted at paths.AuditDir.
func NewFileAuditLog(paths SurfaceHomePaths) *FileAuditLog {
	return &FileAuditLog{paths: paths}
}

// AuditPath returns the JSONL file path for taskID.
func (s *FileAuditLog) AuditPath(taskID string) string {
	return filepath.Join(s.paths.AuditDir, taskID+".jsonl")
}

// Append writes a single JSONL audit event line for event.TaskID.
func (s *FileAuditLog) Append(ctx context.Context, event contracts.AuditEvent) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.MkdirAll(s.paths.AuditDir, 0o755); err != nil {
		return err
	}
	line, err := json.Marshal(event)
	if err != nil {
		return err
	}
	line = append(line, '\n')

	f, err := os.OpenFile(s.AuditPath(event.TaskID), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	_, writeErr := f.Write(line)
	closeErr := f.Close()
	if writeErr != nil {
		return writeErr
	}
	return closeErr
}

func (s *FileAuditLog) readFileLines(filePath string) ([]contracts.AuditEvent, error) {
	rawBytes, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.AuditEvent{}, nil
		}
		return nil, err
	}

	lines := strings.Split(string(rawBytes), "\n")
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
		events = append(events, ev)
	}
	return events, nil
}

// Read returns audit events for taskID, or all events across tasks sorted by timestamp when taskID is empty.
func (s *FileAuditLog) Read(ctx context.Context, taskID string) ([]contracts.AuditEvent, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if taskID != "" {
		return s.readFileLines(s.AuditPath(taskID))
	}

	entries, err := os.ReadDir(s.paths.AuditDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.AuditEvent{}, nil
		}
		return nil, err
	}

	all := make([]contracts.AuditEvent, 0)
	for _, entry := range entries {
		if !entry.Type().IsRegular() || !strings.HasSuffix(entry.Name(), ".jsonl") {
			continue
		}
		rows, err := s.readFileLines(filepath.Join(s.paths.AuditDir, entry.Name()))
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

// --- FileSettingsStore ---

// FileSettingsStore reads and writes Studio appearance settings across user, project, and local layers.
type FileSettingsStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileSettingsStore creates a FileSettingsStore backed by paths and project .baba files.
func NewFileSettingsStore(paths SurfaceHomePaths) *FileSettingsStore {
	return &FileSettingsStore{paths: paths}
}

type layeredSettingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.StudioSettingsPatch
	Skills map[string]map[string]any `json:"skills,omitempty"`
}

func (s *FileSettingsStore) fileForLayer(layer contracts.ConfigLayer, projectDir string) (string, error) {
	switch layer {
	case contracts.LayerUser:
		return s.paths.SettingsFile, nil
	case contracts.LayerProject, contracts.LayerLocal:
		if strings.TrimSpace(projectDir) == "" {
			return "", fmt.Errorf("project directory is required for %q settings layer", layer)
		}
		return ProjectConfigFile(projectDir, "settings", layer), nil
	default:
		return "", fmt.Errorf("unknown settings layer %q", layer)
	}
}

// LayerFiles returns the backing file paths for user, and optionally project and local settings layers.
func (s *FileSettingsStore) LayerFiles(projectDir string) contracts.LayerFiles {
	files := contracts.LayerFiles{
		User: s.paths.SettingsFile,
	}
	if strings.TrimSpace(projectDir) != "" {
		files.Project = ProjectConfigFile(projectDir, "settings", contracts.LayerProject)
		files.Local = ProjectConfigFile(projectDir, "settings", contracts.LayerLocal)
	}
	return files
}

func settingsToPatch(s contracts.StudioSettings) contracts.StudioSettingsPatch {
	mode := s.Mode
	theme := s.Theme
	hue := s.Hue
	tint := s.Tint
	vivid := s.Vivid
	side := s.Side
	motion := s.Motion
	scale := s.Scale
	guardrails := s.Guardrails
	workspaceIcon := s.WorkspaceIcon
	workspaceColor := s.WorkspaceColor
	workspaceIconColor := s.WorkspaceIconColor
	return contracts.StudioSettingsPatch{
		Mode:               &mode,
		Theme:              &theme,
		Hue:                &hue,
		Tint:               &tint,
		Vivid:              &vivid,
		Side:               &side,
		Motion:             &motion,
		Scale:              &scale,
		Guardrails:         &guardrails,
		WorkspaceIcon:      &workspaceIcon,
		WorkspaceColor:     &workspaceColor,
		WorkspaceIconColor: &workspaceIconColor,
	}
}

func applySettingsPatch(base contracts.StudioSettings, patch contracts.StudioSettingsPatch) contracts.StudioSettings {
	clean := core.SanitizeSettingsPatch(&patch)
	out := base
	out.SchemaVersion = 1
	if clean.Mode != nil {
		out.Mode = *clean.Mode
	}
	if clean.Theme != nil {
		out.Theme = *clean.Theme
	}
	if clean.Hue != nil {
		out.Hue = *clean.Hue
	}
	if clean.Tint != nil {
		out.Tint = *clean.Tint
	}
	if clean.Vivid != nil {
		out.Vivid = *clean.Vivid
	}
	if clean.Side != nil {
		out.Side = *clean.Side
	}
	if clean.Motion != nil {
		out.Motion = *clean.Motion
	}
	if clean.Scale != nil {
		out.Scale = *clean.Scale
	}
	if clean.Guardrails != nil {
		out.Guardrails = *clean.Guardrails
	}
	if clean.WorkspaceIcon != nil {
		out.WorkspaceIcon = *clean.WorkspaceIcon
	}
	if clean.WorkspaceColor != nil {
		out.WorkspaceColor = *clean.WorkspaceColor
	}
	if clean.WorkspaceIconColor != nil {
		out.WorkspaceIconColor = *clean.WorkspaceIconColor
	}
	return out
}

func mergeSettingsPatches(base, overlay contracts.StudioSettingsPatch) contracts.StudioSettingsPatch {
	cleanOverlay := core.SanitizeSettingsPatch(&overlay)
	out := core.SanitizeSettingsPatch(&base)
	if cleanOverlay.Mode != nil {
		v := *cleanOverlay.Mode
		out.Mode = &v
	}
	if cleanOverlay.Theme != nil {
		v := *cleanOverlay.Theme
		out.Theme = &v
	}
	if cleanOverlay.Hue != nil {
		v := *cleanOverlay.Hue
		out.Hue = &v
	}
	if cleanOverlay.Tint != nil {
		v := *cleanOverlay.Tint
		out.Tint = &v
	}
	if cleanOverlay.Vivid != nil {
		v := *cleanOverlay.Vivid
		out.Vivid = &v
	}
	if cleanOverlay.Side != nil {
		v := *cleanOverlay.Side
		out.Side = &v
	}
	if cleanOverlay.Motion != nil {
		v := *cleanOverlay.Motion
		out.Motion = &v
	}
	if cleanOverlay.Scale != nil {
		v := *cleanOverlay.Scale
		out.Scale = &v
	}
	if cleanOverlay.Guardrails != nil {
		v := *cleanOverlay.Guardrails
		out.Guardrails = &v
	}
	if cleanOverlay.WorkspaceIcon != nil {
		v := *cleanOverlay.WorkspaceIcon
		out.WorkspaceIcon = &v
	}
	if cleanOverlay.WorkspaceColor != nil {
		v := *cleanOverlay.WorkspaceColor
		out.WorkspaceColor = &v
	}
	if cleanOverlay.WorkspaceIconColor != nil {
		v := *cleanOverlay.WorkspaceIconColor
		out.WorkspaceIconColor = &v
	}
	return out
}

func isSettingsPatchEmpty(p contracts.StudioSettingsPatch) bool {
	return p.Mode == nil &&
		p.Theme == nil &&
		p.Hue == nil &&
		p.Tint == nil &&
		p.Vivid == nil &&
		p.Side == nil &&
		p.Motion == nil &&
		p.Scale == nil &&
		p.Guardrails == nil &&
		p.WorkspaceIcon == nil &&
		p.WorkspaceColor == nil &&
		p.WorkspaceIconColor == nil
}

func (s *FileSettingsStore) loadUnlocked() (contracts.StudioSettings, error) {
	rawBytes, err := os.ReadFile(s.paths.SettingsFile)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return contracts.DefaultStudioSettings, nil
		}
		return contracts.DefaultStudioSettings, err
	}

	var parsed contracts.StudioSettingsPatch
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return core.MergeSettingsLayers(
		core.SettingsLayerInputs{User: &parsed},
		contracts.LayerFiles{User: s.paths.SettingsFile},
	).Effective, nil
}

func sanitizeSkillsMap(raw map[string]map[string]any) map[string]map[string]any {
	if len(raw) == 0 {
		return nil
	}
	out := make(map[string]map[string]any)
	for skill, vals := range raw {
		if !core.IsValidSlug(skill) {
			continue
		}
		cloned := core.CloneSkillSettingsMap(vals)
		if len(cloned) > 0 {
			out[skill] = cloned
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

func (s *FileSettingsStore) loadRawLayerUnlocked(layer contracts.ConfigLayer, projectDir string) (layeredSettingsFile, error) {
	if layer != contracts.LayerUser && strings.TrimSpace(projectDir) == "" {
		return layeredSettingsFile{SchemaVersion: 1}, nil
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return layeredSettingsFile{SchemaVersion: 1}, err
	}
	rawBytes, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return layeredSettingsFile{SchemaVersion: 1}, nil
		}
		return layeredSettingsFile{SchemaVersion: 1}, err
	}
	var parsed layeredSettingsFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return layeredSettingsFile{SchemaVersion: 1}, err
	}
	parsed.SchemaVersion = 1
	parsed.StudioSettingsPatch = core.SanitizeSettingsPatch(&parsed.StudioSettingsPatch)
	parsed.Skills = sanitizeSkillsMap(parsed.Skills)
	return parsed, nil
}

func (s *FileSettingsStore) saveRawLayerUnlocked(layer contracts.ConfigLayer, projectDir string, doc layeredSettingsFile) error {
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return err
	}
	doc.SchemaVersion = 1
	doc.StudioSettingsPatch = core.SanitizeSettingsPatch(&doc.StudioSettingsPatch)
	doc.Skills = sanitizeSkillsMap(doc.Skills)
	if isSettingsPatchEmpty(doc.StudioSettingsPatch) && len(doc.Skills) == 0 {
		if err := os.Remove(filePath); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
		return nil
	}
	bytes, err := marshalIndentedLine(doc)
	if err != nil {
		return err
	}
	return WriteFileAtomic(filePath, bytes)
}

func (s *FileSettingsStore) loadLayerUnlocked(layer contracts.ConfigLayer, projectDir string) (contracts.StudioSettingsPatch, error) {
	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	return raw.StudioSettingsPatch, nil
}

func (s *FileSettingsStore) saveUnlocked(settings contracts.StudioSettings) error {
	raw, err := s.loadRawLayerUnlocked(contracts.LayerUser, "")
	if err != nil {
		return err
	}
	raw.StudioSettingsPatch = settingsToPatch(applySettingsPatch(contracts.DefaultStudioSettings, settingsToPatch(settings)))
	return s.saveRawLayerUnlocked(contracts.LayerUser, "", raw)
}

func (s *FileSettingsStore) patchLayerUnlocked(layer contracts.ConfigLayer, patch contracts.StudioSettingsPatch, projectDir string) (contracts.StudioSettingsPatch, error) {
	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	raw.StudioSettingsPatch = mergeSettingsPatches(raw.StudioSettingsPatch, patch)
	if err := s.saveRawLayerUnlocked(layer, projectDir, raw); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	return raw.StudioSettingsPatch, nil
}

func (s *FileSettingsStore) patchUnlocked(patch contracts.StudioSettingsPatch) (contracts.StudioSettings, error) {
	merged, err := s.patchLayerUnlocked(contracts.LayerUser, patch, "")
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return applySettingsPatch(contracts.DefaultStudioSettings, merged), nil
}

// Load reads and normalizes user-layer StudioSettings.
func (s *FileSettingsStore) Load(ctx context.Context) (contracts.StudioSettings, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.DefaultStudioSettings, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadUnlocked()
}

// Save normalizes and atomically writes user-layer StudioSettings.
func (s *FileSettingsStore) Save(ctx context.Context, settings contracts.StudioSettings) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.saveUnlocked(settings)
}

// Patch merges a sparse patch into user-layer settings, clamps values, and saves atomically.
func (s *FileSettingsStore) Patch(ctx context.Context, patch contracts.StudioSettingsPatch) (contracts.StudioSettings, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.DefaultStudioSettings, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.patchUnlocked(patch)
}

// LoadLayer reads and sanitizes a sparse StudioSettingsPatch for the requested layer.
func (s *FileSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, projectDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLayerUnlocked(layer, projectDir)
}

// PatchLayer merges a sparse patch into the specified config layer and writes atomically.
func (s *FileSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.StudioSettingsPatch, projectDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.patchLayerUnlocked(layer, patch, projectDir)
}

// ResetLayer resets all or selected setting keys in the specified config layer while preserving per-skill settings.
func (s *FileSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, keys []contracts.StudioSettingKey, projectDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	if len(keys) == 0 {
		raw.StudioSettingsPatch = contracts.StudioSettingsPatch{}
		if err := s.saveRawLayerUnlocked(layer, projectDir, raw); err != nil {
			return contracts.StudioSettingsPatch{}, err
		}
		return contracts.StudioSettingsPatch{}, nil
	}

	current := raw.StudioSettingsPatch
	for _, k := range keys {
		switch k {
		case contracts.SettingKeyMode:
			current.Mode = nil
		case contracts.SettingKeyTheme:
			current.Theme = nil
		case contracts.SettingKeyHue:
			current.Hue = nil
		case contracts.SettingKeyTint:
			current.Tint = nil
		case contracts.SettingKeyVivid:
			current.Vivid = nil
		case contracts.SettingKeySide:
			current.Side = nil
		case contracts.SettingKeyMotion:
			current.Motion = nil
		case contracts.SettingKeyScale:
			current.Scale = nil
		case contracts.SettingKeyGuardrails:
			current.Guardrails = nil
		case contracts.SettingKeyWorkspaceIcon:
			current.WorkspaceIcon = nil
		case contracts.SettingKeyWorkspaceColor:
			current.WorkspaceColor = nil
		case contracts.SettingKeyWorkspaceIconColor:
			current.WorkspaceIconColor = nil
		}
	}
	raw.StudioSettingsPatch = core.SanitizeSettingsPatch(&current)
	if err := s.saveRawLayerUnlocked(layer, projectDir, raw); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	return raw.StudioSettingsPatch, nil
}

// LoadSkillLayer reads raw settings for one skill from the requested config layer.
func (s *FileSettingsStore) LoadSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, projectDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return nil, err
	}
	existing := raw.Skills[skill]
	if len(existing) == 0 {
		return nil, nil
	}
	return core.CloneSkillSettingsMap(existing), nil
}

// PatchSkillLayer merges key/value pairs into one skill's settings map in the requested layer (nil deletes a key).
func (s *FileSettingsStore) PatchSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, values map[string]any, projectDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return nil, err
	}
	if raw.Skills == nil {
		raw.Skills = make(map[string]map[string]any)
	}
	next := core.CloneSkillSettingsMap(raw.Skills[skill])
	for k, v := range values {
		if k == "" {
			continue
		}
		if v == nil {
			delete(next, k)
		} else {
			next[k] = v
		}
	}
	if len(next) == 0 {
		delete(raw.Skills, skill)
	} else {
		raw.Skills[skill] = next
	}
	if err := s.saveRawLayerUnlocked(layer, projectDir, raw); err != nil {
		return nil, err
	}
	if len(raw.Skills[skill]) == 0 {
		return nil, nil
	}
	return core.CloneSkillSettingsMap(raw.Skills[skill]), nil
}

// ResetSkillLayer removes all or selected setting keys for one skill in the requested layer.
func (s *FileSettingsStore) ResetSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, keys []string, projectDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, projectDir)
	if err != nil {
		return nil, err
	}
	if len(keys) == 0 {
		delete(raw.Skills, skill)
	} else if cur, ok := raw.Skills[skill]; ok {
		for _, k := range keys {
			delete(cur, k)
		}
		if len(cur) == 0 {
			delete(raw.Skills, skill)
		} else {
			raw.Skills[skill] = cur
		}
	}
	if err := s.saveRawLayerUnlocked(layer, projectDir, raw); err != nil {
		return nil, err
	}
	if len(raw.Skills[skill]) == 0 {
		return nil, nil
	}
	return core.CloneSkillSettingsMap(raw.Skills[skill]), nil
}

// --- FileAuditSettingsStore ---

// FileAuditSettingsStore reads and writes 3-layer audit config (audit.json / .baba/audit.json / .baba/audit.local.json).
type FileAuditSettingsStore struct {
	mu       sync.Mutex
	userFile string
}

// NewFileAuditSettingsStore creates a FileAuditSettingsStore rooted at paths.AuditSettingsFile (or <Root>/config/audit.json).
func NewFileAuditSettingsStore(paths SurfaceHomePaths) *FileAuditSettingsStore {
	userFile := paths.AuditSettingsFile
	if userFile == "" {
		userFile = filepath.Join(paths.Root, "config", "audit.json")
	}
	return &FileAuditSettingsStore{userFile: userFile}
}

type layeredAuditSettingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.AuditSettingsPatch
}

func (s *FileAuditSettingsStore) fileForLayer(layer contracts.ConfigLayer, projectDir string) (string, error) {
	switch layer {
	case contracts.LayerUser:
		return s.userFile, nil
	case contracts.LayerProject, contracts.LayerLocal:
		if strings.TrimSpace(projectDir) == "" {
			return "", fmt.Errorf("project directory is required for %q audit settings layer", layer)
		}
		return ProjectConfigFile(projectDir, "audit", layer), nil
	default:
		return "", fmt.Errorf("unknown audit settings layer %q", layer)
	}
}

// LayerFiles returns the backing file paths for user, and optionally project and local audit settings layers.
func (s *FileAuditSettingsStore) LayerFiles(projectDir string) contracts.LayerFiles {
	files := contracts.LayerFiles{
		User: s.userFile,
	}
	if strings.TrimSpace(projectDir) != "" {
		files.Project = ProjectConfigFile(projectDir, "audit", contracts.LayerProject)
		files.Local = ProjectConfigFile(projectDir, "audit", contracts.LayerLocal)
	}
	return files
}

func (s *FileAuditSettingsStore) loadLayerUnlocked(layer contracts.ConfigLayer, projectDir string) (contracts.AuditSettingsPatch, error) {
	if layer != contracts.LayerUser && strings.TrimSpace(projectDir) == "" {
		return contracts.AuditSettingsPatch{}, nil
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	rawBytes, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return contracts.AuditSettingsPatch{}, nil
		}
		return contracts.AuditSettingsPatch{}, err
	}
	var parsed contracts.AuditSettingsPatch
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	return core.SanitizeAuditSettingsPatch(&parsed), nil
}

// LoadLayer reads and sanitizes a sparse AuditSettingsPatch for the requested layer.
func (s *FileAuditSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, projectDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLayerUnlocked(layer, projectDir)
}

func mergeAuditSettingsPatches(base, overlay contracts.AuditSettingsPatch) contracts.AuditSettingsPatch {
	out := contracts.AuditSettingsPatch{}
	if base.Enabled != nil {
		v := *base.Enabled
		out.Enabled = &v
	}
	if overlay.Enabled != nil {
		v := *overlay.Enabled
		out.Enabled = &v
	}
	if base.Thresholds != nil || overlay.Thresholds != nil {
		var t contracts.DiagnosticThresholdsPatch
		if base.Thresholds != nil {
			t = *base.Thresholds
		}
		if overlay.Thresholds != nil {
			ot := overlay.Thresholds
			if ot.MaxViewBytes != nil {
				v := *ot.MaxViewBytes
				t.MaxViewBytes = &v
			}
			if ot.RefusalLoopCount != nil {
				v := *ot.RefusalLoopCount
				t.RefusalLoopCount = &v
			}
			if ot.ConflictChurnCount != nil {
				v := *ot.ConflictChurnCount
				t.ConflictChurnCount = &v
			}
			if ot.SlowViewMs != nil {
				v := *ot.SlowViewMs
				t.SlowViewMs = &v
			}
			if ot.SlowActMs != nil {
				v := *ot.SlowActMs
				t.SlowActMs = &v
			}
			if ot.SlowSyscallMs != nil {
				v := *ot.SlowSyscallMs
				t.SlowSyscallMs = &v
			}
			if ot.CapabilityDenyCount != nil {
				v := *ot.CapabilityDenyCount
				t.CapabilityDenyCount = &v
			}
		}
		out.Thresholds = &t
	}
	return core.SanitizeAuditSettingsPatch(&out)
}

// PatchLayer merges a sparse audit settings patch into the requested layer and writes atomically.
func (s *FileAuditSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.AuditSettingsPatch, projectDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	current, err := s.loadLayerUnlocked(layer, projectDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	merged := mergeAuditSettingsPatches(current, patch)
	bytes, err := marshalIndentedLine(layeredAuditSettingsFile{
		SchemaVersion:      1,
		AuditSettingsPatch: merged,
	})
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	if err := WriteFileAtomic(filePath, bytes); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	return merged, nil
}

// ResetLayer removes the audit settings file for the requested layer.
func (s *FileAuditSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, projectDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	filePath, err := s.fileForLayer(layer, projectDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if err := os.Remove(filePath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return contracts.AuditSettingsPatch{}, err
	}
	return contracts.AuditSettingsPatch{}, nil
}

// --- FileProjectStore ---

// FileProjectStore persists registered project workspaces in projects.json with collision-safe slugs.
type FileProjectStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileProjectStore creates a FileProjectStore backed by paths.ProjectsFile.
func NewFileProjectStore(paths SurfaceHomePaths) *FileProjectStore {
	return &FileProjectStore{paths: paths}
}

type projectStoreFile struct {
	SchemaVersion int                       `json:"schemaVersion"`
	Projects      []contracts.ProjectRecord `json:"projects"`
}

func slugifyProject(raw string) string {
	cleaned := strings.ToLower(strings.TrimSpace(raw))
	cleaned = nonSlugCharsRe.ReplaceAllString(cleaned, "-")
	cleaned = edgeDashesRe.ReplaceAllString(cleaned, "")
	if cleaned == "" {
		return "workspace"
	}
	return cleaned
}

func (s *FileProjectStore) readAllUnlocked() ([]contracts.ProjectRecord, error) {
	rawBytes, err := os.ReadFile(s.paths.ProjectsFile)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.ProjectRecord{}, nil
		}
		return nil, err
	}

	var parsed projectStoreFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, err
	}
	if parsed.SchemaVersion != 1 || parsed.Projects == nil {
		return []contracts.ProjectRecord{}, nil
	}

	valid := make([]contracts.ProjectRecord, 0, len(parsed.Projects))
	for _, p := range parsed.Projects {
		if p.Slug != "" && p.Name != "" && p.Path != "" && p.AddedAt != "" && p.LastSeenAt != "" {
			valid = append(valid, p)
		}
	}
	return valid, nil
}

func (s *FileProjectStore) writeAllUnlocked(projects []contracts.ProjectRecord) error {
	if projects == nil {
		projects = []contracts.ProjectRecord{}
	}
	payload := projectStoreFile{
		SchemaVersion: 1,
		Projects:      projects,
	}
	bytes, err := marshalIndentedLine(payload)
	if err != nil {
		return err
	}
	return WriteFileAtomic(s.paths.ProjectsFile, bytes)
}

// List returns all registered projects sorted by lastSeenAt descending, then slug ascending.
func (s *FileProjectStore) List(ctx context.Context) ([]contracts.ProjectRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	all, err := s.readAllUnlocked()
	if err != nil {
		return nil, err
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].LastSeenAt != all[j].LastSeenAt {
			return all[i].LastSeenAt > all[j].LastSeenAt
		}
		return all[i].Slug < all[j].Slug
	})
	return all, nil
}

// GetBySlug looks up a registered project by slug.
func (s *FileProjectStore) GetBySlug(ctx context.Context, slug string) (*contracts.ProjectRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	all, err := s.readAllUnlocked()
	if err != nil {
		return nil, err
	}
	for _, p := range all {
		if p.Slug == slug {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}

// GetByPath looks up a registered project by normalized directory path.
func (s *FileProjectStore) GetByPath(ctx context.Context, projectDir string) (*contracts.ProjectRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	normalized := absPath(projectDir)
	all, err := s.readAllUnlocked()
	if err != nil {
		return nil, err
	}
	for _, p := range all {
		if absPath(p.Path) == normalized {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}

// Touch registers a project directory (assigning a collision-safe slug) or updates its lastSeenAt timestamp.
func (s *FileProjectStore) Touch(ctx context.Context, projectDir string, name string) (contracts.ProjectRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.ProjectRecord{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	normalized := absPath(projectDir)
	now := time.Now().UTC().Format(isoMillisFormat)

	all, err := s.readAllUnlocked()
	if err != nil {
		return contracts.ProjectRecord{}, err
	}

	trimmedName := strings.TrimSpace(name)
	for i, existing := range all {
		if absPath(existing.Path) == normalized {
			updated := existing
			if trimmedName != "" {
				updated.Name = trimmedName
			}
			updated.LastSeenAt = now
			all[i] = updated
			if err := s.writeAllUnlocked(all); err != nil {
				return contracts.ProjectRecord{}, err
			}
			return updated, nil
		}
	}

	displayName := trimmedName
	if displayName == "" {
		base := filepath.Base(normalized)
		if base == "" || base == "." || base == string(filepath.Separator) {
			displayName = "workspace"
		} else {
			displayName = base
		}
	}

	baseSlug := slugifyProject(displayName)
	slug := baseSlug
	suffix := 2
	hasSlug := func(candidate string) bool {
		for _, p := range all {
			if p.Slug == candidate {
				return true
			}
		}
		return false
	}
	for hasSlug(slug) {
		slug = fmt.Sprintf("%s-%d", baseSlug, suffix)
		suffix++
	}

	created := contracts.ProjectRecord{
		Slug:       slug,
		Name:       displayName,
		Path:       normalized,
		AddedAt:    now,
		LastSeenAt: now,
	}
	all = append(all, created)
	if err := s.writeAllUnlocked(all); err != nil {
		return contracts.ProjectRecord{}, err
	}
	return created, nil
}

// Remove deletes a project by slug and reports whether an entry was removed.
func (s *FileProjectStore) Remove(ctx context.Context, slug string) (bool, error) {
	if err := checkCtx(ctx); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	all, err := s.readAllUnlocked()
	if err != nil {
		return false, err
	}
	next := make([]contracts.ProjectRecord, 0, len(all))
	for _, p := range all {
		if p.Slug != slug {
			next = append(next, p)
		}
	}
	if len(next) == len(all) {
		return false, nil
	}
	if err := s.writeAllUnlocked(next); err != nil {
		return false, err
	}
	return true, nil
}

// --- DaemonInfo helpers ---

// ReadDaemonInfo reads daemon.json or returns (nil, nil) if absent.
func ReadDaemonInfo(paths SurfaceHomePaths) (*contracts.DaemonInfo, error) {
	rawBytes, err := os.ReadFile(paths.DaemonFile)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var info contracts.DaemonInfo
	if err := json.Unmarshal(rawBytes, &info); err != nil {
		return nil, err
	}
	return &info, nil
}

// WriteDaemonInfo atomically writes daemon.json.
func WriteDaemonInfo(paths SurfaceHomePaths, info contracts.DaemonInfo) error {
	bytes, err := marshalIndentedLine(info)
	if err != nil {
		return err
	}
	return WriteFileAtomic(paths.DaemonFile, bytes)
}

// RemoveDaemonInfo removes daemon.json if it exists.
func RemoveDaemonInfo(paths SurfaceHomePaths) error {
	err := os.Remove(paths.DaemonFile)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

type openTasksFile struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Tasks         []contracts.OpenTaskRecord `json:"tasks"`
}

// ReadOpenTasks reads open-tasks.json or returns an empty slice when absent.
func ReadOpenTasks(paths SurfaceHomePaths) ([]contracts.OpenTaskRecord, error) {
	rawBytes, err := os.ReadFile(paths.OpenTasksFile)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var parsed openTasksFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, err
	}
	out := make([]contracts.OpenTaskRecord, 0, len(parsed.Tasks))
	seen := make(map[string]struct{}, len(parsed.Tasks))
	for _, rec := range parsed.Tasks {
		id := strings.TrimSpace(rec.TaskID)
		skill := strings.TrimSpace(rec.Skill)
		if id == "" || skill == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		rec.TaskID = id
		rec.Skill = skill
		out = append(out, rec)
	}
	return out, nil
}

// WriteOpenTasks atomically persists open-tasks.json.
func WriteOpenTasks(paths SurfaceHomePaths, tasks []contracts.OpenTaskRecord) error {
	if tasks == nil {
		tasks = []contracts.OpenTaskRecord{}
	}
	bytes, err := marshalIndentedLine(openTasksFile{
		SchemaVersion: 1,
		Tasks:         tasks,
	})
	if err != nil {
		return err
	}
	return WriteFileAtomic(paths.OpenTasksFile, bytes)
}
