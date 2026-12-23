// FileHomeStore: the list of homes the voss knows, in homes.json.
package stores

import (
	"context"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.HomeStore = (*FileHomeStore)(nil)

// FileHomeStore keeps the known homes, each with a slug of its own.
type FileHomeStore struct {
	mu   sync.Mutex
	path string
}

// NewFileHomeStore creates a store over the list in the data folder.
func NewFileHomeStore(paths DataPaths) *FileHomeStore {
	return &FileHomeStore{path: paths.HomesFile}
}

type homesFile struct {
	SchemaVersion int                    `json:"schemaVersion"`
	Homes         []contracts.HomeRecord `json:"homes"`
}

func (s *FileHomeStore) load() ([]contracts.HomeRecord, error) {
	var held homesFile
	if _, err := readJSON(s.path, &held); err != nil {
		return nil, err
	}
	homes := make([]contracts.HomeRecord, 0, len(held.Homes))
	if held.SchemaVersion != 1 {
		return homes, nil
	}
	for _, home := range held.Homes {
		if home.Slug != "" && home.Name != "" && home.Path != "" && home.AddedAt != "" && home.LastSeenAt != "" {
			homes = append(homes, home)
		}
	}
	return homes, nil
}

func (s *FileHomeStore) save(homes []contracts.HomeRecord) error {
	return writeJSON(s.path, homesFile{SchemaVersion: 1, Homes: homes})
}

func (s *FileHomeStore) find(ctx context.Context, match func(contracts.HomeRecord) bool) (*contracts.HomeRecord, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	homes, err := s.load()
	if err != nil {
		return nil, err
	}
	if i := slices.IndexFunc(homes, match); i >= 0 {
		return &homes[i], nil
	}
	return nil, nil
}

func liesAt(homeDir string) func(contracts.HomeRecord) bool {
	dir := files.Abs(homeDir)
	return func(home contracts.HomeRecord) bool { return files.Abs(home.Path) == dir }
}

func hasSlug(slug string) func(contracts.HomeRecord) bool {
	return func(home contracts.HomeRecord) bool { return home.Slug == slug }
}

// List returns every home, the last seen first.
func (s *FileHomeStore) List(ctx context.Context) ([]contracts.HomeRecord, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	homes, err := s.load()
	if err != nil {
		return nil, err
	}
	sort.Slice(homes, func(i, j int) bool {
		if homes[i].LastSeenAt != homes[j].LastSeenAt {
			return homes[i].LastSeenAt > homes[j].LastSeenAt
		}
		return homes[i].Slug < homes[j].Slug
	})
	return homes, nil
}

// GetBySlug returns the home with a slug, or nil.
func (s *FileHomeStore) GetBySlug(ctx context.Context, slug string) (*contracts.HomeRecord, error) {
	return s.find(ctx, hasSlug(slug))
}

// GetByPath returns the home at a folder, or nil.
func (s *FileHomeStore) GetByPath(ctx context.Context, homeDir string) (*contracts.HomeRecord, error) {
	return s.find(ctx, liesAt(homeDir))
}

// Touch notes that a home was just seen, and adds one that is new. A name that is not blank becomes the home's name.
func (s *FileHomeStore) Touch(ctx context.Context, homeDir string, name string) (contracts.HomeRecord, error) {
	if err := ctx.Err(); err != nil {
		return contracts.HomeRecord{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	homes, err := s.load()
	if err != nil {
		return contracts.HomeRecord{}, err
	}
	name = strings.TrimSpace(name)
	now := time.Now().UTC().Format(contracts.TimeLayout)

	i := slices.IndexFunc(homes, liesAt(homeDir))
	if i < 0 {
		dir := files.Abs(homeDir)
		if name == "" {
			name = core.HomeName(dir)
		}
		slug := core.HomeSlug(name, func(slug string) bool { return slices.ContainsFunc(homes, hasSlug(slug)) })
		homes = append(homes, contracts.HomeRecord{Slug: slug, Path: dir, AddedAt: now})
		i = len(homes) - 1
	}
	if name != "" {
		homes[i].Name = name
	}
	homes[i].LastSeenAt = now
	if err := s.save(homes); err != nil {
		return contracts.HomeRecord{}, err
	}
	return homes[i], nil
}

// Remove takes a home off the list, and reports whether it was on it.
func (s *FileHomeStore) Remove(ctx context.Context, slug string) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	homes, err := s.load()
	if err != nil {
		return false, err
	}
	kept := slices.DeleteFunc(slices.Clone(homes), hasSlug(slug))
	if len(kept) == len(homes) {
		return false, nil
	}
	return true, s.save(kept)
}
