// Discover approved bundles without executing them. Each call gets a fresh read-only snapshot.
package local

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type observerCase struct{ Field, Equals, Tool string }
type binding struct {
	ObserveWhen            []observerCase
	Title, Detail, Observe string
	// Files and folders of the project whose change makes the baba read again.
	Watch []string
	// Addresses outside Voss that the baba may show, once the person has granted them.
	Origins []string
	// Folders of the project with the pictures, sounds and videos it shows.
	Files    []string
	Checkout bool
	version  string
	// What its tools do that a person must know first.
	consequences map[string]domain.Consequence
}

type operation struct {
	tool                domain.Tool
	grant, bundle, code string
}

func limitedFile(path string, limit int64) ([]byte, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, errors.New("invalid tool file")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return bounded(f, limit)
}

func bounded(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if int64(len(data)) > limit {
		return nil, domain.ErrSnapshotLimit
	}
	return data, err
}

func (o operation) approved() ([]byte, error) {
	hash, err := limitedFile(o.grant, 128)
	if err != nil {
		return nil, err
	}
	b, err := limitedFile(o.bundle, 1<<20)
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(b)) != strings.TrimSpace(string(hash)) {
		return nil, errors.New("unapproved tool version")
	}
	return b, nil
}

func (o operation) granted() bool {
	capability := o.tool.Source.Capability()
	if capability == "" {
		return true
	}
	if capability == "sealed" && o.tool.Scope != "project" {
		return false
	}
	return o.pinned(capability, o.tool.Version)
}

func (o operation) pinned(capability, version string) bool {
	pin, err := limitedFile(strings.TrimSuffix(o.grant, ".sha256")+"."+capability+".sha256", 128)
	return err == nil && strings.TrimSpace(string(pin)) == version
}

// The address becomes part of a policy header, so nothing else may stand in it.
var originForm = regexp.MustCompile(`^(https://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?|http://(127\.0\.0\.1|localhost):([0-9]{1,5}|\*))$`)

func (a *Apps) discoverTools(loc location, pkg string) (map[string]binding, error) {
	if a.Data == "" {
		return nil, nil
	}
	grants := a.Data
	if loc.scope == "project" {
		grants = filepath.Join(a.Root, "dist")
	}
	op := operation{
		grant:  filepath.Join(grants, "grants", loc.scope, filepath.Base(loc.dir), pkg+".sha256"),
		bundle: filepath.Join(loc.dir, pkg, "dist", "tools.json"),
	}
	b, err := op.approved()
	// An unapproved or outdated package grants no capabilities, including to its own UI.
	if err != nil {
		return nil, nil
	}
	var manifest struct {
		Format int
		Code   string
		Tools  map[string]domain.Tool
		Babas  map[string]binding
	}
	if json.Unmarshal(b, &manifest) != nil || manifest.Format != 1 || manifest.Code == "" || len(manifest.Tools) == 0 {
		return nil, fmt.Errorf("invalid tool package %s", pkg)
	}
	op.code = manifest.Code
	version := fmt.Sprintf("%x", sha256.Sum256(b))
	for name, t := range manifest.Tools {
		t.Scope, t.Owner, t.Version, t.Name = loc.scope, pkg, version, pkg+"."+name
		if !t.Valid() {
			return nil, fmt.Errorf("invalid declaration for %s", t.Name)
		}
		key := t.Scope + "/" + t.Name
		if _, exists := a.tools[key]; exists {
			return nil, fmt.Errorf("duplicate operation %s", key)
		}
		for _, caller := range t.Babas {
			if _, ok := manifest.Babas[caller]; !ok {
				return nil, fmt.Errorf("undeclared caller for %s", t.Name)
			}
		}
		op.tool = t
		if op.granted() {
			a.tools[key] = op
		}
	}
	for name, meta := range manifest.Babas {
		if !slug.MatchString(name) || meta.Title == "" {
			return nil, fmt.Errorf("invalid baba binding for %s", pkg)
		}
		for _, paths := range [][]string{meta.Watch, meta.Files} {
			for _, path := range paths {
				if !fs.ValidPath(path) || path == "." || len(paths) > 16 {
					return nil, fmt.Errorf("invalid path to watch or to show for %s", name)
				}
			}
		}
		for _, origin := range meta.Origins {
			if !originForm.MatchString(origin) || len(meta.Origins) > 8 {
				return nil, fmt.Errorf("invalid origin for %s", name)
			}
		}
		if !op.pinned("origins", version) {
			meta.Origins = nil
		}
		validate := func(tool string) bool {
			spec, ok := manifest.Tools[tool]
			return ok && !spec.Source.Writes() && spec.Source.Capability() == "" && slices.Contains(spec.Babas, name) && spec.Accepts(json.RawMessage("{}"))
		}
		if meta.Observe != "" {
			if !validate(meta.Observe) {
				return nil, fmt.Errorf("invalid observer for %s", name)
			}
			meta.Observe = pkg + "." + meta.Observe
		}
		for i, r := range meta.ObserveWhen {
			if r.Field == "" || !validate(r.Tool) {
				return nil, fmt.Errorf("invalid conditional observer for %s", name)
			}
			meta.ObserveWhen[i].Tool = pkg + "." + r.Tool
		}
		meta.version = version
		meta.consequences = map[string]domain.Consequence{}
		for tool, spec := range manifest.Tools {
			if slices.Contains(spec.Babas, name) && len(spec.Consequence.Facts()) > 0 {
				meta.consequences[tool] = spec.Consequence
			}
		}
		manifest.Babas[name] = meta
	}
	return manifest.Babas, nil
}

func (a *Apps) Tools(scope string) []domain.Tool {
	var list []domain.Tool
	for _, op := range a.tools {
		if op.tool.Scope == scope {
			list = append(list, op.tool)
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Name < list[j].Name })
	return list
}

type directoryItem struct {
	ID     string `json:"id"`
	Path   string `json:"path"`
	Title  string `json:"title"`
	Folder string `json:"folder"`
}

func (a *Apps) directory(scope, tree string) []directoryItem {
	items := []directoryItem{}
	for _, app := range a.List() {
		if !strings.HasPrefix(app.ID, scope+"/") {
			continue
		}
		if app.Checkout && tree != "" {
			app.Path = strings.Replace(app.Path, "/"+app.Project+"/", "/"+app.Project+"@"+tree+"/", 1)
		}
		items = append(items, directoryItem{app.ID, app.Path, app.Title, app.Folder})
	}
	return items
}

func (a *Apps) Execute(parent context.Context, t domain.Tool, tree string, call domain.Invocation, input json.RawMessage) (json.RawMessage, error) {
	limit := 10 * time.Second
	if t.Source.Kind == "command" {
		limit = 35 * time.Second
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	op, ok := a.tools[t.Scope+"/"+t.Name]
	if !ok || op.tool.Version != t.Version {
		return nil, errors.New("tool unavailable")
	}
	b, err := op.approved()
	if err != nil || fmt.Sprintf("%x", sha256.Sum256(b)) != t.Version {
		return nil, domain.ErrToolChanged
	}
	if !op.granted() {
		return nil, domain.ErrToolDenied
	}
	t = op.tool
	var root string
	if tree != "" || t.Source.Kind == "tracked" || t.Source.Kind == "threads" || t.Source.Kind == "command" {
		project := t.Scope
		if project == "project" {
			project = projectName(a.Root)
		}
		root, err = a.ProjectFolder(ctx, project, tree)
		if err != nil {
			return nil, domain.ErrSourceUnavailable
		}
	}
	var source any
	switch t.Source.Kind {
	case "directory":
		source = a.directory(t.Scope, tree)
	case "github":
		source, err = githubSnapshot(ctx, t.Source, input)
	case "command":
		source, err = commandResult(ctx, root, t.Source.Run, call.Interface, input)
	case "audit":
		if a.Audit == nil {
			return nil, domain.ErrSourceUnavailable
		}
		source, err = a.Audit.history(t.Scope, call.ID)
	case "threads":
		source, err = a.Threads.history(ctx, root, t.Source, input)
	case "notes":
		if a.Audit == nil {
			return nil, domain.ErrSourceUnavailable
		}
		source, err = a.Audit.notes(ctx, t.Scope, a.Threads)
	case "sealed", "revision":
		source, err = a.vault(t.Owner, t.Source.Kind, input)
	case "tracked":
		source, err = tracked(ctx, root, t.Source)
	}
	var refusal domain.Refusal
	if errors.Is(err, domain.ErrInvalidInput) || errors.Is(err, domain.ErrSnapshotLimit) || errors.As(err, &refusal) {
		return nil, err
	}
	if err != nil {
		return nil, domain.ErrSourceUnavailable
	}
	args, err := json.Marshal([]any{input, source})
	if err != nil || len(args) > 6<<20 {
		return nil, domain.ErrSnapshotLimit
	}
	quoted, _ := json.Marshal(string(args))
	name, _ := json.Marshal(strings.TrimPrefix(t.Name, t.Owner+"."))
	script := op.code + "\n;JSON.stringify(globalThis.__skill.tools[" + string(name) + "].run(...JSON.parse(" + string(quoted) + ")))"
	value, err := runScript(ctx, script, 6<<20)
	if err != nil {
		return nil, err
	}
	switch t.Source.Kind {
	case "note", "close":
		// The handler accepts the input or refuses it. The host commits exactly what the caller sent.
		if value != "true" || a.Audit == nil {
			return nil, domain.ErrInvalidInput
		}
		if t.Source.Kind == "note" {
			err = a.Audit.leaveNote(t.Scope, input)
		} else {
			err = a.Audit.closeNote(t.Scope, input)
		}
		if err != nil {
			return nil, err
		}
	case "retention", "append":
		var proposed int
		if json.Unmarshal([]byte(value), &proposed) != nil || !t.Output.Matches(float64(proposed)) {
			return nil, domain.ErrInvalidResult
		}
		switch t.Source.Kind {
		case "retention":
			var in struct{ Limit int }
			if json.Unmarshal(input, &in) != nil || in.Limit != proposed || a.Audit == nil {
				return nil, domain.ErrInvalidInput
			}
			if err = a.Audit.retain(t.Scope, in.Limit); err != nil {
				return nil, err
			}
		case "append":
			var in struct {
				Revision          int
				Version           int
				Salt, Nonce, Body string
			}
			if json.Unmarshal(input, &in) != nil || in.Revision < 0 || proposed != in.Revision+1 {
				return nil, domain.ErrInvalidInput
			}
			req, _ := json.Marshal(map[string]any{"revision": in.Revision, "data": envelope{in.Version, in.Salt, in.Nonce, in.Body}})
			if _, err = a.vault(t.Owner, "append", req); err != nil {
				return nil, err
			}
		}
	}
	return json.RawMessage(value), nil
}

func tracked(ctx context.Context, root string, s domain.Source) (map[string]string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-c", "core.fsmonitor=false", "--literal-pathspecs", "ls-files", "-z", "--"}, s.Roots...)...)
	cmd.Dir = root
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	names, err := bounded(stdout, 1<<20)
	if err != nil {
		stdout.Close()
	}
	wait := cmd.Wait()
	if err != nil {
		return nil, err
	}
	if wait != nil {
		return nil, errors.New("cannot list tracked files")
	}
	dir, err := os.OpenRoot(root)
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	remaining := int64(4 << 20)
	files := map[string]string{}
	for _, name := range strings.Split(string(names), "\x00") {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if !strings.HasSuffix(name, s.Suffix) {
			continue
		}
		// Ignore deleted paths and symlinks, including symlinked parent directories.
		valid := true
		for part := name; part != "."; part = filepath.Dir(part) {
			info, err := dir.Lstat(part)
			if err != nil || info.Mode()&os.ModeSymlink != 0 || (part == name && !info.Mode().IsRegular()) {
				valid = false
				break
			}
		}
		if !valid {
			continue
		}
		f, err := dir.Open(name)
		if err != nil {
			return nil, err
		}
		content, err := bounded(f, remaining)
		f.Close()
		if err != nil {
			return nil, err
		}
		remaining -= int64(len(content))
		files[name] = string(content)
	}
	return files, nil
}
