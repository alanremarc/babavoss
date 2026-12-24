// Package skilldist finds the built skills on this machine. This file finds, reads, and describes their bundles.
package skilldist

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	programFile = "program.js"
	screenDir   = "screen"
	avatarFile  = "avatar.svg"
)

var _ ports.SkillRegistry = (*Registry)(nil)

// shelf is a directory that holds skills by name. sub is where a skill has its dist: "dist", or "" when it is one itself.
type shelf struct {
	dir string
	sub string
}

func (s shelf) distOf(skill string) string { return filepath.Join(s.dir, skill, s.sub) }

// avatarOf is the avatar of a skill, or "". One in the dist comes before one in the source beside it.
func (s shelf) avatarOf(skill string) string {
	places := []string{s.distOf(skill)}
	if s.sub != "" {
		places = append(places, filepath.Join(s.dir, skill))
	}
	for _, dir := range places {
		if file := filepath.Join(dir, avatarFile); isFile(file) {
			return file
		}
	}
	return ""
}

// skills lists the directories on the shelf that are named like a skill, built or not.
func (s shelf) skills() []string {
	entries, _ := os.ReadDir(s.dir)
	var names []string
	for _, entry := range entries {
		if domain.IsValidSlug(entry.Name()) && isDir(filepath.Join(s.dir, entry.Name())) {
			names = append(names, entry.Name())
		}
	}
	return names
}

// DescribeFunc evaluates a compiled program.js without host capabilities and returns its declared schemas and about metadata.
type DescribeFunc func(ctx context.Context, skillName, code string) (domain.ProgramDescription, error)

// Registry finds bundles, and remembers what each version of a program says of itself.
type Registry struct {
	distDir  string
	userHome string
	describe DescribeFunc

	mu       sync.Mutex
	known    map[string]described // by skill and hash
	workdirs []string             // that were asked about, for the watchers
	watchers map[*watcher]struct{}
}

type described struct {
	said domain.ProgramDescription
	err  error
}

// New creates a Registry. distDir is $BABAVOSS_DIST. Without a userHome, the person's own skills are left out.
func New(distDir, userHome string, describe DescribeFunc) *Registry {
	return &Registry{
		distDir:  absolute(distDir),
		userHome: absolute(userHome),
		describe: describe,
		known:    make(map[string]described),
		watchers: make(map[*watcher]struct{}),
	}
}

// shelves lists where to look: $BABAVOSS_DIST, the skills of the workdir, and the person's own skills. The first that
// has a skill wins its name.
func (r *Registry) shelves(workdir string) []shelf {
	var shelves []shelf
	if r.distDir != "" {
		shelves = append(shelves, shelf{dir: r.distDir})
	}
	add := func(base string, dirs ...string) {
		if base == "" {
			return
		}
		for _, dir := range dirs {
			shelves = append(shelves, shelf{dir: filepath.Join(base, dir), sub: "dist"})
		}
	}
	add(workdir, "skills", "examples", ".agents/skills", ".claude/skills")
	add(r.userHome, ".agents/skills", ".claude/skills")
	return shelves
}

// Discover lists the skills a workdir can use, by name.
func (r *Registry) Discover(ctx context.Context, workdir string) ([]domain.SkillBundle, error) {
	workdir = absolute(workdir)
	r.follow(workdir)
	bundles := []domain.SkillBundle{}
	seen := make(map[string]bool)
	for _, shelf := range r.shelves(workdir) {
		for _, skill := range shelf.skills() {
			if seen[skill] {
				continue
			}
			bundle, err := r.load(ctx, shelf, skill)
			if errors.Is(err, domain.ErrNotFound) {
				continue
			}
			if err != nil {
				return nil, err
			}
			seen[skill] = true
			bundles = append(bundles, *bundle)
		}
	}
	slices.SortFunc(bundles, func(a, b domain.SkillBundle) int { return cmp.Compare(a.Name, b.Name) })
	return bundles, nil
}

// Find returns the bundle of a skill, also when it is broken.
func (r *Registry) Find(ctx context.Context, workdir, skill string) (*domain.SkillBundle, error) {
	if domain.IsValidSlug(skill) {
		workdir = absolute(workdir)
		r.follow(workdir)
		for _, shelf := range r.shelves(workdir) {
			bundle, err := r.load(ctx, shelf, skill)
			if !errors.Is(err, domain.ErrNotFound) {
				return bundle, err
			}
		}
	}
	return nil, domain.NewError(domain.E_NOT_FOUND, "no built skill is called %q", skill)
}

// load reads one bundle. It fails with domain.ErrNotFound when there is no program.js, and otherwise only when ctx ends:
// whatever is wrong with the bundle stands in Broken.
func (r *Registry) load(ctx context.Context, shelf shelf, skill string) (*domain.SkillBundle, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	dist := shelf.distOf(skill)
	file := filepath.Join(dist, programFile)
	if !isFile(file) {
		return nil, domain.ErrNotFound
	}
	bundle := &domain.SkillBundle{Name: skill, Schemas: []string{}, DistDir: dist, ProgramPath: file}
	if screen := filepath.Join(dist, screenDir); isFile(filepath.Join(screen, "index.html")) {
		bundle.HasScreen, bundle.ScreenDir = true, screen
	}
	if avatar := shelf.avatarOf(skill); avatar != "" {
		if svg, err := os.ReadFile(avatar); err == nil {
			bundle.AvatarPath, bundle.AvatarSVG = avatar, string(svg)
		}
	}

	code, err := os.ReadFile(file)
	if errors.Is(err, os.ErrNotExist) { // a build just took it away
		return nil, domain.ErrNotFound
	}
	if err != nil {
		bundle.Broken = "program.js cannot be read: " + err.Error()
		return bundle, nil
	}
	bundle.Code, bundle.Hash = string(code), domain.HashProgram(code)

	said, err := r.describeOnce(ctx, skill, bundle.Hash, bundle.Code)
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil {
		bundle.Broken = reason(err)
		return bundle, nil
	}
	bundle.Schemas, bundle.About, bundle.Source = said.Schemas, said.About, said.About.Source
	if said.About.Name != skill {
		// Sessions find their skill by the name of its directory.
		bundle.Broken = fmt.Sprintf("about.name is %q, and the skill lies in a directory called %q", said.About.Name, skill)
	}
	return bundle, nil
}

// describeOnce asks each version of a program once. Only what follows from its code is remembered, not that the machine was
// too busy.
func (r *Registry) describeOnce(ctx context.Context, skill, hash, code string) (domain.ProgramDescription, error) {
	key := skill + " " + hash
	r.mu.Lock()
	answer, ok := r.known[key]
	r.mu.Unlock()
	if ok {
		return answer.said, answer.err
	}
	said, err := r.describe(ctx, skill, code)
	var failure *domain.Error
	if err == nil || (errors.As(err, &failure) && failure.Code == domain.E_PROGRAM) {
		r.mu.Lock()
		r.known[key] = described{said, err}
		r.mu.Unlock()
	}
	return said, err
}

func reason(err error) string {
	var failure *domain.Error
	if errors.As(err, &failure) {
		return failure.Message
	}
	return err.Error()
}

func absolute(dir string) string {
	if dir == "" {
		return ""
	}
	if abs, err := filepath.Abs(dir); err == nil {
		return abs
	}
	return dir
}

func isFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.Mode().IsRegular()
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
