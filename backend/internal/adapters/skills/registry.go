// Package skills finds the skills on this machine. This file finds the firmware a home can use: what was given to it, and
// what lies in its skill folders and in the folders for every home.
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

// Registry finds the firmware of a home, and what each file says of itself.
type Registry struct {
	given           contracts.GivenStore
	globalSkillDirs []string
	warn            func(file, problem string)

	described descriptions
	digests   digests
}

// NewRegistry creates a registry. given holds what homes were given; globalSkillDirs are looked into after the folders of
// a home; warn hears of files that cannot be used.
func NewRegistry(describe contracts.DescribeProgram, given contracts.GivenStore, warn func(file, problem string), globalSkillDirs ...string) *Registry {
	r := &Registry{given: given, warn: warn, described: descriptions{describe: describe}}
	for _, dir := range globalSkillDirs {
		if dir = strings.TrimSpace(dir); dir != "" {
			r.globalSkillDirs = append(r.globalSkillDirs, dir)
		}
	}
	return r
}

// Refresh forgets the digests of all folders.
func (r *Registry) Refresh() {
	r.digests.forget()
}

// HomeSkillDirs lists the folders of a home that hold skills. Of two skills with one name, the one in the earlier folder wins.
func HomeSkillDirs(homeDir string) []string {
	return []string{
		filepath.Join(homeDir, "skills"),
		filepath.Join(homeDir, ".agents", "skills"),
		filepath.Join(homeDir, ".claude", "skills"),
	}
}

// BuiltFirmware is where the build of a skill folder puts its firmware.
func BuiltFirmware(skillDir string) string {
	return filepath.Join(skillDir, "dist", contracts.FirmwareFile)
}

// firmwareIn lists the built firmware in a folder of skills.
func firmwareIn(skillsDir string) []string {
	entries, _ := os.ReadDir(skillsDir)
	var found []string
	for _, entry := range entries {
		if file := BuiltFirmware(filepath.Join(skillsDir, entry.Name())); files.IsFile(file) {
			found = append(found, file)
		}
	}
	return found
}

// paths lists every firmware file a home can use, the one that wins a name first.
func (r *Registry) paths(homeDir string) ([]string, error) {
	var all []string
	if strings.TrimSpace(homeDir) != "" {
		given, err := r.given.Paths(homeDir)
		if err != nil {
			return nil, err
		}
		all = given
		for _, dir := range HomeSkillDirs(homeDir) {
			all = append(all, firmwareIn(dir)...)
		}
	}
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

// each visits every firmware of a home until visit is done, the one that wins a name first.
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
		Dir:     dir,
		Source:  r.sourceOf(homeDir, file),
		Version: core.BlobHash(code),
	}
	built := filepath.Base(dir) == "dist"
	if built {
		skill.Dir = filepath.Dir(dir)
	}
	// Any other folder may hold anything, so a file in it is taken alone.
	if filepath.Base(file) == contracts.FirmwareFile && (built || files.IsFile(filepath.Join(dir, "index.html"))) {
		skill.Folder = dir
		skill.HasUI = files.IsFile(filepath.Join(dir, contracts.ScreenFile))
		skill.Avatar = r.readAvatar(dir)
		if skill.Files, err = r.digests.of(dir); err != nil {
			return nil, err
		}
	}

	said, first, err := r.described.of(ctx, skill.Version, nameByPlace(skill), skill.Code)
	switch {
	case ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		skill.Name, skill.Broken = nameByPlace(skill), err.Error()
		if first {
			r.warn(file, skill.Broken)
		}
	default:
		skill.Name, skill.Form, skill.About = said.About.Name, said.Form, said.About
	}
	return skill, nil
}

// nameByPlace is what a firmware is called that has not said its name: the folder it was built in, or its file.
func nameByPlace(skill *contracts.DiscoveredSkill) string {
	place := skill.Dir
	if file := filepath.Base(skill.File); file != contracts.FirmwareFile {
		place = strings.TrimSuffix(file, filepath.Ext(file))
	}
	name := core.AddressWord(filepath.Base(place))
	if !core.IsValidSlug(name) {
		return "unnamed"
	}
	return name
}

// sourceOf says whose a firmware is: every home's when it lies in a folder for every home, or else this home's.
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

// Avatars returns the images of a home's blueprints by skill name, "" where the author drew none.
func (r *Registry) Avatars(ctx context.Context, homeDir string) (map[string]string, error) {
	drawn := make(map[string]string)
	err := r.walk(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		drawn[skill.Name] = skill.Avatar
		return false
	})
	return drawn, err
}

// Discover lists the firmware a home can use, sorted by name. A broken file is listed with its reason.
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

// All returns every firmware file a home can use, the one that wins a name before the others of that name.
func (r *Registry) All(ctx context.Context, homeDir string) ([]contracts.DiscoveredSkill, error) {
	var all []contracts.DiscoveredSkill
	err := r.each(ctx, homeDir, func(skill contracts.DiscoveredSkill) bool {
		all = append(all, skill)
		return false
	})
	return all, err
}
