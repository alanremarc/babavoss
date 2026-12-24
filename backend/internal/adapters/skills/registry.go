// Package skills finds the skills on this machine. This file finds the firmware a baba of a folder can use: what
// lies in the folder's skills, what was given to the voss, and what lies in the person's own skills.
package skills

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.SkillRegistry = (*Registry)(nil)

// Registry finds the firmware of a folder, and what each file says of itself.
type Registry struct {
	given           contracts.GivenStore
	globalSkillDirs []string
	warn            func(file, problem string)

	described descriptions
}

// NewRegistry creates a registry. globalSkillDirs hold the person's own skills, and are looked into last; warn hears of files that cannot be used.
func NewRegistry(describe contracts.DescribeProgram, given contracts.GivenStore, warn func(file, problem string), globalSkillDirs ...string) *Registry {
	r := &Registry{given: given, warn: warn, described: descriptions{describe: describe}}
	for _, dir := range globalSkillDirs {
		if dir = strings.TrimSpace(dir); dir != "" {
			r.globalSkillDirs = append(r.globalSkillDirs, dir)
		}
	}
	return r
}

// HomeSkillDirs lists where a folder keeps its skills. Of two skills with one name, the one in the earlier folder wins.
func HomeSkillDirs(homeDir string) []string {
	return []string{
		filepath.Join(homeDir, "skills"),
		filepath.Join(homeDir, ".agents", "skills"),
		filepath.Join(homeDir, ".claude", "skills"),
	}
}

// FirmwareOf is where a skill folder has its firmware, when it is a tool.
func FirmwareOf(skillDir string) string {
	return filepath.Join(skillDir, contracts.FirmwareFile)
}

// firmwareIn lists the firmware in a folder of skills. A skill without any is no tool.
func firmwareIn(skillsDir string) []string {
	entries, _ := os.ReadDir(skillsDir)
	var found []string
	for _, entry := range entries {
		if file := FirmwareOf(filepath.Join(skillsDir, entry.Name())); files.IsFile(file) {
			found = append(found, file)
		}
	}
	return found
}

// paths lists every firmware file a baba of a folder can use, the one that wins a name first.
func (r *Registry) paths(homeDir string) ([]string, error) {
	var all []string
	if strings.TrimSpace(homeDir) != "" {
		for _, dir := range HomeSkillDirs(homeDir) {
			all = append(all, firmwareIn(dir)...)
		}
	}
	given, err := r.given.Paths()
	if err != nil {
		return nil, err
	}
	all = append(all, given...)
	for _, dir := range r.globalSkillDirs {
		all = append(all, firmwareIn(dir)...)
	}

	seen := make(map[string]bool) // a file can be reached by several links
	once := all[:0:0]
	for _, file := range all {
		real, err := filepath.EvalSymlinks(file)
		if err != nil || seen[real] {
			continue
		}
		seen[real] = true
		once = append(once, file)
	}
	return once, nil
}

// each visits every firmware of a folder until visit is done, the one that wins a name first.
func (r *Registry) each(ctx context.Context, homeDir string, visit func(skill contracts.DiscoveredSkill) (done bool)) error {
	paths, err := r.paths(homeDir)
	if err != nil {
		return err
	}
	for _, file := range paths {
		skill, err := r.Read(ctx, homeDir, file)
		if err != nil {
			return err
		}
		if skill != nil && visit(*skill) {
			return nil
		}
	}
	return nil
}

// walk is each, but of two with one name it visits the first.
func (r *Registry) walk(ctx context.Context, homeDir string, visit func(skill contracts.DiscoveredSkill) (done bool)) error {
	named := make(map[string]bool)
	return r.each(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		if named[skill.Name] {
			return false
		}
		named[skill.Name] = true
		return visit(skill)
	})
}

// Read describes the firmware at a path, or returns nil when no file is there.
func (r *Registry) Read(ctx context.Context, homeDir, file string) (*contracts.DiscoveredSkill, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	file = files.Abs(file)
	if !files.IsFile(file) {
		return nil, nil
	}
	code, err := files.Read(file)
	if err != nil || code == nil {
		return nil, err
	}

	dir := filepath.Dir(file)
	skill := &contracts.DiscoveredSkill{
		File:    file,
		Code:    string(code),
		Avatar:  r.readAvatar(dir),
		Source:  r.sourceOf(homeDir, file),
		Version: core.BlobHash(code),
	}
	if screen := filepath.Join(dir, contracts.ScreenFolder); files.IsDir(screen) {
		skill.Screen, skill.HasUI = screen, files.IsFile(filepath.Join(screen, "index.html"))
	}

	said, first, err := r.described.of(ctx, skill.Version, nameByPlace(file), skill.Code)
	switch {
	case ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		skill.Name, skill.Broken = nameByPlace(file), err.Error()
		if first {
			r.warn(file, skill.Broken)
		}
	default:
		skill.Name, skill.Form, skill.About = said.About.Name, said.Form, said.About
	}
	return skill, nil
}

// nameByPlace is what a firmware is called that has not said its name: its folder, or its file when that has a name of its own.
func nameByPlace(file string) string {
	place := filepath.Dir(file)
	if base := filepath.Base(file); base != contracts.FirmwareFile {
		place = strings.TrimSuffix(base, filepath.Ext(base))
	}
	name := core.AddressWord(filepath.Base(place))
	if !core.IsValidSlug(name) {
		return "unnamed"
	}
	return name
}

// sourceOf says whether a firmware is the person's own.
func (r *Registry) sourceOf(homeDir, file string) contracts.SkillSourceKind {
	for _, dir := range HomeSkillDirs(files.Abs(homeDir)) {
		if homeDir != "" && files.IsBelow(dir, file) {
			return contracts.SkillSourceHome
		}
	}
	for _, dir := range r.globalSkillDirs {
		if files.IsBelow(files.Abs(dir), file) {
			return contracts.SkillSourceGlobal
		}
	}
	return contracts.SkillSourceHome
}

// readAvatar reads the image a blueprint's author drew, or "" when there is none that can be used.
func (r *Registry) readAvatar(folder string) string {
	file := filepath.Join(folder, contracts.BlueprintAvatarFile)
	raw, err := os.ReadFile(file)
	if err != nil {
		return ""
	}
	svg, err := core.CleanAvatar(string(raw))
	if err != nil {
		r.warn(file, err.Error())
	}
	return svg
}

// Discover lists the firmware a baba of a folder can use, sorted by name. A broken file is listed with its reason.
func (r *Registry) Discover(ctx context.Context, homeDir string) ([]contracts.DiscoveredSkill, error) {
	found := []contracts.DiscoveredSkill{}
	err := r.walk(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		found = append(found, skill)
		return false
	})
	sort.Slice(found, func(i, j int) bool { return found[i].Name < found[j].Name })
	return found, err
}

// Find returns the firmware of a name, or nil.
func (r *Registry) Find(ctx context.Context, homeDir string, skillName string) (*contracts.DiscoveredSkill, error) {
	var match *contracts.DiscoveredSkill
	err := r.walk(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		if skill.Name == skillName {
			match = &skill
		}
		return match != nil
	})
	return match, err
}

// All returns every firmware file a baba of a folder can use, the one that wins a name before the others of that name.
func (r *Registry) All(ctx context.Context, homeDir string) ([]contracts.DiscoveredSkill, error) {
	var all []contracts.DiscoveredSkill
	err := r.each(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		all = append(all, skill)
		return false
	})
	return all, err
}
