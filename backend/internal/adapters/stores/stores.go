// File-backed SaveStore, SettingsStore, AuditSettingsStore, HomeStore, AuditLog, and DaemonInfo adapters.
package stores

import (
	"context"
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
	_ contracts.SaveStore     = (*FileSaveStore)(nil)
	_ contracts.SettingsStore = (*FileSettingsStore)(nil)
	_ contracts.HomeStore     = (*FileHomeStore)(nil)
	_ contracts.AuditLog      = (*FileAuditLog)(nil)
)

var (
	nonSlugCharsRe = regexp.MustCompile(`[^a-z0-9-]+`)
	edgeDashesRe   = regexp.MustCompile(`^-+|-+$`)
)

const isoMillisFormat = "2006-01-02T15:04:05.000Z"

// HomeConfigFile resolves <homeDir>/.baba/<kind>.json or <kind>.local.json.
func HomeConfigFile(homeDir, kind string, layer contracts.ConfigLayer) string {
	filename := kind + ".json"
	if layer == contracts.LayerLocal {
		filename = kind + ".local.json"
	}
	return filepath.Join(absPath(homeDir), ".baba", filename)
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

// FileSaveStore persists per-baba auto-checkpoints at saves/<babaId>.save.json.
type FileSaveStore struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileSaveStore creates a FileSaveStore rooted at paths.SavesDir.
func NewFileSaveStore(paths DataPaths) *FileSaveStore {
	return &FileSaveStore{paths: paths}
}

// NewFileResetStore creates a FileSaveStore of the states resets cleared, one per baba, rooted at paths.ResetsDir.
func NewFileResetStore(paths DataPaths) *FileSaveStore {
	paths.SavesDir = paths.ResetsDir
	return &FileSaveStore{paths: paths}
}

// SavePath returns the checkpoint file path for babaID.
func (s *FileSaveStore) SavePath(babaID string) string {
	return filepath.Join(s.paths.SavesDir, babaID+".save.json")
}

type rawSaveEnvelope struct {
	SchemaVersion *int    `json:"schemaVersion"`
	BabaID        *string `json:"babaId"`
	// Checkpoints written before pages were renamed to babas carry the id as pageId.
	LegacyPageID *string `json:"pageId"`
	Skill        string  `json:"skill"`
	Title        string  `json:"title,omitempty"`
	HomeDir      string  `json:"homeDir"`
	Gen          *int    `json:"gen"`
	SavedAt      string  `json:"savedAt"`
	State        any     `json:"state"`
}

func (s *FileSaveStore) loadUnlocked(babaID string) (*contracts.SaveEnvelope, error) {
	rawBytes, err := os.ReadFile(s.SavePath(babaID))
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

	if parsed.BabaID == nil {
		parsed.BabaID = parsed.LegacyPageID
	}
	if parsed.SchemaVersion == nil || *parsed.SchemaVersion != 1 || parsed.Gen == nil || parsed.BabaID == nil {
		return nil, nil
	}

	return &contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        *parsed.BabaID,
		Skill:         parsed.Skill,
		Title:         parsed.Title,
		HomeDir:       parsed.HomeDir,
		Gen:           *parsed.Gen,
		SavedAt:       parsed.SavedAt,
		State:         parsed.State,
	}, nil
}

// Load reads a baba checkpoint or returns (nil, nil) if absent or schema-invalid.
func (s *FileSaveStore) Load(ctx context.Context, babaID string) (*contracts.SaveEnvelope, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadUnlocked(babaID)
}

// Save atomically writes a baba checkpoint.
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
	return WriteFileAtomic(s.SavePath(envelope.BabaID), data)
}

// List returns all valid checkpoints sorted by savedAt descending, then babaId ascending.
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
		babaID := strings.TrimSuffix(entry.Name(), suffix)
		env, err := s.loadUnlocked(babaID)
		if err != nil || env == nil {
			continue
		}
		envelopes = append(envelopes, *env)
	}

	sort.Slice(envelopes, func(i, j int) bool {
		if envelopes[i].SavedAt != envelopes[j].SavedAt {
			return envelopes[i].SavedAt > envelopes[j].SavedAt
		}
		return envelopes[i].BabaID < envelopes[j].BabaID
	})

	return envelopes, nil
}

// Remove deletes a baba checkpoint if it exists.
func (s *FileSaveStore) Remove(ctx context.Context, babaID string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	err := os.Remove(s.SavePath(babaID))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// --- FileAuditLog ---

// FileAuditLog persists append-only per-baba audit events at audit/<babaId>.jsonl.
type FileAuditLog struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileAuditLog creates a FileAuditLog rooted at paths.AuditDir.
func NewFileAuditLog(paths DataPaths) *FileAuditLog {
	return &FileAuditLog{paths: paths}
}

// AuditPath returns the JSONL file path for babaID.
func (s *FileAuditLog) AuditPath(babaID string) string {
	return filepath.Join(s.paths.AuditDir, babaID+".jsonl")
}

// Append writes a single JSONL audit event line for event.BabaID.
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

	f, err := os.OpenFile(s.AuditPath(event.BabaID), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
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

// Read returns audit events for babaID, or all events across babas sorted by timestamp when babaID is empty.
func (s *FileAuditLog) Read(ctx context.Context, babaID string) ([]contracts.AuditEvent, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	if babaID != "" {
		return s.readFileLines(s.AuditPath(babaID))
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

// FileSettingsStore reads and writes Studio appearance settings across user, home, and local layers.
type FileSettingsStore struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileSettingsStore creates a FileSettingsStore backed by paths and home .baba files.
func NewFileSettingsStore(paths DataPaths) *FileSettingsStore {
	return &FileSettingsStore{paths: paths}
}

type layeredSettingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.StudioSettingsPatch
	Skills map[string]map[string]any `json:"skills,omitempty"`
}

func (s *FileSettingsStore) fileForLayer(layer contracts.ConfigLayer, homeDir string) (string, error) {
	switch layer {
	case contracts.LayerUser:
		return s.paths.SettingsFile, nil
	case contracts.LayerHome, contracts.LayerLocal:
		if strings.TrimSpace(homeDir) == "" {
			return "", fmt.Errorf("home directory is required for %q settings layer", layer)
		}
		return HomeConfigFile(homeDir, "settings", layer), nil
	default:
		return "", fmt.Errorf("unknown settings layer %q", layer)
	}
}

// LayerFiles returns the backing file paths for user, and optionally home and local settings layers.
func (s *FileSettingsStore) LayerFiles(homeDir string) contracts.LayerFiles {
	files := contracts.LayerFiles{
		User: s.paths.SettingsFile,
	}
	if strings.TrimSpace(homeDir) != "" {
		files.Home = HomeConfigFile(homeDir, "settings", contracts.LayerHome)
		files.Local = HomeConfigFile(homeDir, "settings", contracts.LayerLocal)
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
	return contracts.StudioSettingsPatch{
		Mode:   &mode,
		Theme:  &theme,
		Hue:    &hue,
		Tint:   &tint,
		Vivid:  &vivid,
		Side:   &side,
		Motion: &motion,
		Scale:  &scale,
		Calls:  core.SanitizeCallControls(&s.Calls),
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
	out.Calls = core.OverlayCallControls(out.Calls, clean.Calls)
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
	if cleanOverlay.Calls != nil {
		merged := core.OverlayCallControls(contracts.CallControls{}, out.Calls)
		merged = core.OverlayCallControls(merged, cleanOverlay.Calls)
		out.Calls = &merged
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
		p.Calls == nil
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

func (s *FileSettingsStore) loadRawLayerUnlocked(layer contracts.ConfigLayer, homeDir string) (layeredSettingsFile, error) {
	if layer != contracts.LayerUser && strings.TrimSpace(homeDir) == "" {
		return layeredSettingsFile{SchemaVersion: 1}, nil
	}
	filePath, err := s.fileForLayer(layer, homeDir)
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

func (s *FileSettingsStore) saveRawLayerUnlocked(layer contracts.ConfigLayer, homeDir string, doc layeredSettingsFile) error {
	filePath, err := s.fileForLayer(layer, homeDir)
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

func (s *FileSettingsStore) loadLayerUnlocked(layer contracts.ConfigLayer, homeDir string) (contracts.StudioSettingsPatch, error) {
	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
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

func (s *FileSettingsStore) patchLayerUnlocked(layer contracts.ConfigLayer, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettingsPatch, error) {
	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
	if err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	raw.StudioSettingsPatch = mergeSettingsPatches(raw.StudioSettingsPatch, patch)
	if err := s.saveRawLayerUnlocked(layer, homeDir, raw); err != nil {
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
func (s *FileSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLayerUnlocked(layer, homeDir)
}

// PatchLayer merges a sparse patch into the specified config layer and writes atomically.
func (s *FileSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.patchLayerUnlocked(layer, patch, homeDir)
}

// ResetLayer resets all or selected setting keys in the specified config layer while preserving per-skill settings.
func (s *FileSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, keys []contracts.StudioSettingKey, homeDir string) (contracts.StudioSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
	if err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	if len(keys) == 0 {
		raw.StudioSettingsPatch = contracts.StudioSettingsPatch{}
		if err := s.saveRawLayerUnlocked(layer, homeDir, raw); err != nil {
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
		case contracts.SettingKeyCalls:
			current.Calls = nil
		}
	}
	raw.StudioSettingsPatch = core.SanitizeSettingsPatch(&current)
	if err := s.saveRawLayerUnlocked(layer, homeDir, raw); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	return raw.StudioSettingsPatch, nil
}

// LoadSkillLayer reads raw settings for one skill from the requested config layer.
func (s *FileSettingsStore) LoadSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, homeDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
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
func (s *FileSettingsStore) PatchSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, values map[string]any, homeDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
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
	if err := s.saveRawLayerUnlocked(layer, homeDir, raw); err != nil {
		return nil, err
	}
	if len(raw.Skills[skill]) == 0 {
		return nil, nil
	}
	return core.CloneSkillSettingsMap(raw.Skills[skill]), nil
}

// ResetSkillLayer removes all or selected setting keys for one skill in the requested layer.
func (s *FileSettingsStore) ResetSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, keys []string, homeDir string) (map[string]any, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, err := s.loadRawLayerUnlocked(layer, homeDir)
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
	if err := s.saveRawLayerUnlocked(layer, homeDir, raw); err != nil {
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
func NewFileAuditSettingsStore(paths DataPaths) *FileAuditSettingsStore {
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

func (s *FileAuditSettingsStore) fileForLayer(layer contracts.ConfigLayer, homeDir string) (string, error) {
	switch layer {
	case contracts.LayerUser:
		return s.userFile, nil
	case contracts.LayerHome, contracts.LayerLocal:
		if strings.TrimSpace(homeDir) == "" {
			return "", fmt.Errorf("home directory is required for %q audit settings layer", layer)
		}
		return HomeConfigFile(homeDir, "audit", layer), nil
	default:
		return "", fmt.Errorf("unknown audit settings layer %q", layer)
	}
}

// LayerFiles returns the backing file paths for user, and optionally home and local audit settings layers.
func (s *FileAuditSettingsStore) LayerFiles(homeDir string) contracts.LayerFiles {
	files := contracts.LayerFiles{
		User: s.userFile,
	}
	if strings.TrimSpace(homeDir) != "" {
		files.Home = HomeConfigFile(homeDir, "audit", contracts.LayerHome)
		files.Local = HomeConfigFile(homeDir, "audit", contracts.LayerLocal)
	}
	return files
}

func (s *FileAuditSettingsStore) loadLayerUnlocked(layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	if layer != contracts.LayerUser && strings.TrimSpace(homeDir) == "" {
		return contracts.AuditSettingsPatch{}, nil
	}
	filePath, err := s.fileForLayer(layer, homeDir)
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
func (s *FileAuditSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.loadLayerUnlocked(layer, homeDir)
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
func (s *FileAuditSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.AuditSettingsPatch, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	filePath, err := s.fileForLayer(layer, homeDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	current, err := s.loadLayerUnlocked(layer, homeDir)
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
func (s *FileAuditSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	filePath, err := s.fileForLayer(layer, homeDir)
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

// --- FileHomeStore ---

// FileHomeStore persists registered home homes in homes.json with collision-safe slugs.
type FileHomeStore struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileHomeStore creates a FileHomeStore backed by paths.HomesFile.
func NewFileHomeStore(paths DataPaths) *FileHomeStore {
	return &FileHomeStore{paths: paths}
}

type homeStoreFile struct {
	SchemaVersion int                    `json:"schemaVersion"`
	Homes         []contracts.HomeRecord `json:"homes"`
	Projects      []contracts.HomeRecord `json:"projects,omitempty"`
}

func slugifyHome(raw string) string {
	cleaned := strings.ToLower(strings.TrimSpace(raw))
	cleaned = nonSlugCharsRe.ReplaceAllString(cleaned, "-")
	cleaned = edgeDashesRe.ReplaceAllString(cleaned, "")
	if cleaned == "" {
		return "home"
	}
	return cleaned
}

func (s *FileHomeStore) readAllUnlocked() ([]contracts.HomeRecord, error) {
	rawBytes, err := os.ReadFile(s.paths.HomesFile)
	if errors.Is(err, os.ErrNotExist) {
		// Until the first write, homes come from the list written when they were called projects.
		rawBytes, err = os.ReadFile(filepath.Join(s.paths.ConfigDir, "projects.json"))
	}
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return []contracts.HomeRecord{}, nil
		}
		return nil, err
	}

	var parsed homeStoreFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, err
	}
	if parsed.Homes == nil {
		parsed.Homes = parsed.Projects
	}
	if parsed.SchemaVersion != 1 || parsed.Homes == nil {
		return []contracts.HomeRecord{}, nil
	}

	valid := make([]contracts.HomeRecord, 0, len(parsed.Homes))
	for _, p := range parsed.Homes {
		if p.Slug != "" && p.Name != "" && p.Path != "" && p.AddedAt != "" && p.LastSeenAt != "" {
			valid = append(valid, p)
		}
	}
	return valid, nil
}

func (s *FileHomeStore) writeAllUnlocked(homes []contracts.HomeRecord) error {
	if homes == nil {
		homes = []contracts.HomeRecord{}
	}
	payload := homeStoreFile{
		SchemaVersion: 1,
		Homes:         homes,
	}
	bytes, err := marshalIndentedLine(payload)
	if err != nil {
		return err
	}
	return WriteFileAtomic(s.paths.HomesFile, bytes)
}

// List returns all registered homes sorted by lastSeenAt descending, then slug ascending.
func (s *FileHomeStore) List(ctx context.Context) ([]contracts.HomeRecord, error) {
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

// GetBySlug looks up a registered home by slug.
func (s *FileHomeStore) GetBySlug(ctx context.Context, slug string) (*contracts.HomeRecord, error) {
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

// GetByPath looks up a registered home by normalized directory path.
func (s *FileHomeStore) GetByPath(ctx context.Context, homeDir string) (*contracts.HomeRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	normalized := absPath(homeDir)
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

// Touch registers a home directory (assigning a collision-safe slug) or updates its lastSeenAt timestamp.
func (s *FileHomeStore) Touch(ctx context.Context, homeDir string, name string) (contracts.HomeRecord, error) {
	if err := checkCtx(ctx); err != nil {
		return contracts.HomeRecord{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	normalized := absPath(homeDir)
	now := time.Now().UTC().Format(isoMillisFormat)

	all, err := s.readAllUnlocked()
	if err != nil {
		return contracts.HomeRecord{}, err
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
				return contracts.HomeRecord{}, err
			}
			return updated, nil
		}
	}

	displayName := trimmedName
	if displayName == "" {
		base := filepath.Base(normalized)
		if base == "" || base == "." || base == string(filepath.Separator) {
			displayName = "home"
		} else {
			displayName = base
		}
	}

	baseSlug := slugifyHome(displayName)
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

	created := contracts.HomeRecord{
		Slug:       slug,
		Name:       displayName,
		Path:       normalized,
		AddedAt:    now,
		LastSeenAt: now,
	}
	all = append(all, created)
	if err := s.writeAllUnlocked(all); err != nil {
		return contracts.HomeRecord{}, err
	}
	return created, nil
}

// Remove deletes a home by slug and reports whether an entry was removed.
func (s *FileHomeStore) Remove(ctx context.Context, slug string) (bool, error) {
	if err := checkCtx(ctx); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	all, err := s.readAllUnlocked()
	if err != nil {
		return false, err
	}
	next := make([]contracts.HomeRecord, 0, len(all))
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
func ReadDaemonInfo(paths DataPaths) (*contracts.DaemonInfo, error) {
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
func WriteDaemonInfo(paths DataPaths, info contracts.DaemonInfo) error {
	bytes, err := marshalIndentedLine(info)
	if err != nil {
		return err
	}
	return WriteFileAtomic(paths.DaemonFile, bytes)
}

// RemoveDaemonInfo removes daemon.json if it exists.
func RemoveDaemonInfo(paths DataPaths) error {
	err := os.Remove(paths.DaemonFile)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

type openBabasFile struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Babas         []contracts.OpenBabaRecord `json:"babas"`
}

// ReadOpenBabas reads open-babas.json or returns an empty slice when absent.
func ReadOpenBabas(paths DataPaths) ([]contracts.OpenBabaRecord, error) {
	rawBytes, err := os.ReadFile(paths.OpenBabasFile)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, err
	}
	var parsed openBabasFile
	if err := json.Unmarshal(rawBytes, &parsed); err != nil {
		return nil, err
	}
	out := make([]contracts.OpenBabaRecord, 0, len(parsed.Babas))
	seen := make(map[string]struct{}, len(parsed.Babas))
	for _, rec := range parsed.Babas {
		id := strings.TrimSpace(rec.BabaID)
		skill := strings.TrimSpace(rec.Skill)
		if id == "" || skill == "" {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		rec.BabaID = id
		rec.Skill = skill
		out = append(out, rec)
	}
	return out, nil
}

// WriteOpenBabas atomically persists open-babas.json.
func WriteOpenBabas(paths DataPaths, babas []contracts.OpenBabaRecord) error {
	if babas == nil {
		babas = []contracts.OpenBabaRecord{}
	}
	bytes, err := marshalIndentedLine(openBabasFile{
		SchemaVersion: 1,
		Babas:         babas,
	})
	if err != nil {
		return err
	}
	return WriteFileAtomic(paths.OpenBabasFile, bytes)
}
