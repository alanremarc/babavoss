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

var _ contracts.ToolRegistry = (*Registry)(nil)

// Registry finds the firmware of a folder, and what each file says of itself.
type Registry struct {
	given           contracts.GivenStore
	globalSkillDirs []string
	warn            func(file, problem string)

	described descriptions
}

// NewRegistry creates a registry. globalSkillDirs hold the person's own skills, and are looked into last; warn hears of files that cannot be used.
func NewRegistry(describe contracts.DescribeFirmware, given contracts.GivenStore, warn func(file, problem string), globalSkillDirs ...string) *Registry {
	r := &Registry{given: given, warn: warn, described: descriptions{describe: describe}}
	for _, dir := range globalSkillDirs {
		if dir = strings.TrimSpace(dir); dir != "" {
			r.globalSkillDirs = append(r.globalSkillDirs, dir)
		}
	}
	return r
}

// FolderSkillDirs lists where a folder keeps its skills. Of two skills with one name, the one in the earlier folder wins.
func FolderSkillDirs(folder string) []string {
	return []string{
		filepath.Join(folder, "skills"),
		filepath.Join(folder, ".agents", "skills"),
		filepath.Join(folder, ".claude", "skills"),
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
func (r *Registry) paths(folder string) ([]string, error) {
	var all []string
	if strings.TrimSpace(folder) != "" {
		for _, dir := range FolderSkillDirs(folder) {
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
func (r *Registry) each(ctx context.Context, folder string, visit func(tool contracts.DiscoveredTool) (done bool)) error {
	paths, err := r.paths(folder)
	if err != nil {
		return err
	}
	for _, file := range paths {
		tool, err := r.Read(ctx, folder, file)
		if err != nil {
			return err
		}
		if tool != nil && visit(*tool) {
			return nil
		}
	}
	return nil
}

// walk is each, but of two with one name it visits the first.
func (r *Registry) walk(ctx context.Context, folder string, visit func(tool contracts.DiscoveredTool) (done bool)) error {
	named := make(map[string]bool)
	return r.each(ctx, folder, func(tool contracts.DiscoveredTool) bool {
		if named[tool.Name] {
			return false
		}
		named[tool.Name] = true
		return visit(tool)
	})
}

// Read describes the firmware at a path, or returns nil when no file is there.
func (r *Registry) Read(ctx context.Context, folder, file string) (*contracts.DiscoveredTool, error) {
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
	tool := &contracts.DiscoveredTool{
		File:    file,
		Code:    string(code),
		Avatar:  r.readAvatar(dir),
		Source:  r.sourceOf(folder, file),
		Version: core.BlobHash(code),
	}
	if screen := filepath.Join(dir, contracts.ScreenFolder); files.IsDir(screen) {
		tool.Screen, tool.HasUI = screen, files.IsFile(filepath.Join(screen, "index.html"))
	}

	said, first, err := r.described.of(ctx, tool.Version, nameByPlace(file), tool.Code)
	switch {
	case ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		tool.Name, tool.Broken = nameByPlace(file), err.Error()
		if first {
			r.warn(file, tool.Broken)
		}
	default:
		tool.Name, tool.Form, tool.About = said.About.Name, said.Form, said.About
	}
	return tool, nil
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
func (r *Registry) sourceOf(folder, file string) contracts.ToolSourceKind {
	for _, dir := range FolderSkillDirs(files.Abs(folder)) {
		if folder != "" && files.IsBelow(dir, file) {
			return contracts.ToolSourceFolder
		}
	}
	for _, dir := range r.globalSkillDirs {
		if files.IsBelow(files.Abs(dir), file) {
			return contracts.ToolSourceGlobal
		}
	}
	return contracts.ToolSourceFolder
}

// readAvatar reads the image a firmware's author drew, or "" when there is none that can be used.
func (r *Registry) readAvatar(folder string) string {
	file := filepath.Join(folder, contracts.FirmwareAvatarFile)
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
func (r *Registry) Discover(ctx context.Context, folder string) ([]contracts.DiscoveredTool, error) {
	found := []contracts.DiscoveredTool{}
	err := r.walk(ctx, folder, func(tool contracts.DiscoveredTool) bool {
		found = append(found, tool)
		return false
	})
	sort.Slice(found, func(i, j int) bool { return found[i].Name < found[j].Name })
	return found, err
}

// Find returns the firmware of a name, or nil.
func (r *Registry) Find(ctx context.Context, folder string, toolName string) (*contracts.DiscoveredTool, error) {
	var match *contracts.DiscoveredTool
	err := r.walk(ctx, folder, func(tool contracts.DiscoveredTool) bool {
		if tool.Name == toolName {
			match = &tool
		}
		return match != nil
	})
	return match, err
}

// All returns every firmware file a baba of a folder can use, the one that wins a name before the others of that name.
func (r *Registry) All(ctx context.Context, folder string) ([]contracts.DiscoveredTool, error) {
	var all []contracts.DiscoveredTool
	err := r.each(ctx, folder, func(tool contracts.DiscoveredTool) bool {
		all = append(all, tool)
		return false
	})
	return all, err
}
