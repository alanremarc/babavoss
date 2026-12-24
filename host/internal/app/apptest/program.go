// A skill registry, a small program that keeps a list, and the machine it calls.
package apptest

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// Skill is the name of the skill that Skills has at first.
const Skill = "board"

// Skills is a ports.SkillRegistry of built bundles.
type Skills struct {
	mu       sync.Mutex
	bundles  map[string]domain.SkillBundle
	local    map[string]domain.SkillBundle // by workdir and name
	onChange func(skill string)
}

var _ ports.SkillRegistry = (*Skills)(nil)

func NewSkills() *Skills {
	s := &Skills{bundles: map[string]domain.SkillBundle{}, local: map[string]domain.SkillBundle{}}
	s.set(Bundle("v1", "board/1"))
	return s
}

// Bundle is a build of the board. Its hash is the version.
func Bundle(version string, schemas ...string) domain.SkillBundle {
	return domain.SkillBundle{
		Name: Skill, Source: "github:owner/repo/skills/board", Schemas: schemas, Hash: version, Code: version, DistDir: "/dist/board",
		About: domain.ProgramAbout{
			Name: Skill, Description: "Keeps a list", Source: "github:owner/repo/skills/board",
			Paths: &domain.DeclaredPaths{Read: []string{"notes"}},
			Calls: []domain.HostCallDecl{{Call: domain.CallFsRead, Label: "read the notes"}, {Call: domain.CallExec, Label: "log in", Sensitive: true}},
		},
	}
}

func (s *Skills) set(bundle domain.SkillBundle) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.bundles[bundle.Name] = bundle
}

// Put adds or replaces a bundle and tells the watcher.
func (s *Skills) Put(bundle domain.SkillBundle) {
	s.set(bundle)
	s.changed(bundle.Name)
}

// PutIn adds or replaces a bundle that only one workdir has, where it comes before any other, and tells the watcher.
func (s *Skills) PutIn(workdir string, bundle domain.SkillBundle) {
	s.mu.Lock()
	s.local[workdir+"/"+bundle.Name] = bundle
	s.mu.Unlock()
	s.changed(bundle.Name)
}

// Remove takes a bundle away and tells the watcher.
func (s *Skills) Remove(name string) {
	s.mu.Lock()
	delete(s.bundles, name)
	s.mu.Unlock()
	s.changed(name)
}

func (s *Skills) changed(name string) {
	s.mu.Lock()
	onChange := s.onChange
	s.mu.Unlock()
	if onChange != nil {
		onChange(name)
	}
}

func (s *Skills) Discover(_ context.Context, workdir string) ([]domain.SkillBundle, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var all []domain.SkillBundle
	for name, bundle := range s.bundles {
		if local, ok := s.local[workdir+"/"+name]; ok {
			bundle = local
		}
		all = append(all, bundle)
	}
	return all, nil
}

func (s *Skills) Find(_ context.Context, workdir, skill string) (*domain.SkillBundle, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	bundle, ok := s.local[workdir+"/"+skill]
	if !ok {
		bundle, ok = s.bundles[skill]
	}
	if !ok {
		return nil, domain.NewError(domain.E_NOT_FOUND, "no skill %q", skill)
	}
	return &bundle, nil
}

func (s *Skills) Watch(onChange func(string)) (io.Closer, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onChange = onChange
	return closer(s.unwatch), nil
}

type closer func() error

func (c closer) Close() error { return c() }

// Runner is a ports.VMRunner whose every VM runs the board.
//
// The board keeps items, as {"items":[...]} in its newest schema and as {"list":"a,b"} in "board/1" when it knows a newer
// one. It refuses to add nothing, "crash" throws after it changed something, "go" leads to another route, "die" ends the VM,
// and "call" makes the host call in its payload.
type Runner struct {
	mu  sync.Mutex
	vms []*VM
	// BootError, when set, is what every boot fails with.
	BootError error
}

var _ ports.VMRunner = (*Runner)(nil)

// VMs returns every VM launched so far.
func (r *Runner) VMs() []*VM {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.vms)
}

// FailBoot sets what the next boots fail with.
func (r *Runner) FailBoot(err error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.BootError = err
}

func (r *Runner) Launch(_ context.Context, spec ports.VMSpec) (ports.VM, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	vm := &VM{Spec: spec, bootError: r.BootError, done: make(chan struct{})}
	r.vms = append(r.vms, vm)
	return vm, nil
}

// VM runs the board.
type VM struct {
	Spec      ports.VMSpec
	bootError error

	mu     sync.Mutex
	items  []string
	events int // of watched files
	found  *domain.BootFound
	once   sync.Once
	done   chan struct{}
}

// Found is what the VM booted from.
func (v *VM) Found() *domain.BootFound {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.found
}

func (v *VM) Describe() domain.ProgramDescription { return domain.ProgramDescription{} }

func (v *VM) Boot(_ context.Context, _ ports.VMTurn, found *domain.BootFound) error {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.bootError != nil {
		return v.bootError
	}
	v.found = found
	if found == nil {
		return nil
	}
	var state struct {
		Items []string `json:"items"`
		List  string   `json:"list"`
	}
	if err := json.Unmarshal(found.State, &state); err != nil {
		return domain.NewError(domain.E_PROGRAM, "boot: %v", err)
	}
	v.items = state.Items
	if state.List != "" {
		v.items = strings.Split(state.List, ",")
	}
	return nil
}

func (v *VM) View(_ context.Context, _ ports.VMTurn, route string) (domain.SessionView, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if route == "/broken" {
		return domain.SessionView{}, domain.NewError(domain.E_PROGRAM, "view: no such route")
	}
	view := domain.SessionView{
		Route: route, Title: fmt.Sprintf("%d items", len(v.items)),
		Facts: map[string]any{"count": len(v.items), "events": v.events},
		Actions: []domain.ActionSpec{{Name: "add", Description: "Add an item", Params: map[string]domain.ActionParam{
			"text": {Type: "string", Required: true},
		}}},
	}
	if len(v.items) > 0 {
		view.Actions = append(view.Actions, domain.ActionSpec{Name: "clear", Description: "Remove every item"})
	}
	return view, nil
}

func (v *VM) Text(_ context.Context, view domain.SessionView) ([]domain.TextPart, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	return []domain.TextPart{
		{Key: "head", Text: "The board of " + view.Route},
		{Key: "items", Text: "Items: " + strings.Join(v.items, ", "), Actions: []string{"add", "fly"}},
		{Key: "events", Text: fmt.Sprintf("Files changed: %d", v.events)},
	}, nil
}

func (v *VM) Act(ctx context.Context, turn ports.VMTurn, action string, payload any, _ string) (domain.ActResult, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return domain.ActResult{}, err
	}
	var params struct {
		Text   any                 `json:"text"`
		Route  string              `json:"route"`
		Call   domain.HostCallName `json:"call"`
		Params json.RawMessage     `json:"params"`
	}
	_ = json.Unmarshal(raw, &params)
	if action == "call" { // without the lock, as a program waits for its host
		if _, err := v.Spec.Calls.Call(ctx, v, params.Call, params.Params, turn.Cause); err != nil {
			return domain.ActResult{Reason: err.Error()}, nil
		}
		return domain.ActResult{OK: true}, nil
	}

	v.mu.Lock()
	defer v.mu.Unlock()
	switch action {
	case "add":
		if params.Text == nil {
			return domain.ActResult{Reason: "text is missing"}, nil
		}
		v.items = append(v.items, fmt.Sprint(params.Text))
		return domain.ActResult{OK: true, Summary: fmt.Sprintf("added %v", params.Text)}, nil
	case "clear":
		v.items = nil
		return domain.ActResult{OK: true}, nil
	case "go":
		return domain.ActResult{OK: true, Route: params.Route}, nil
	case "crash":
		v.items = append(v.items, "half done")
		return domain.ActResult{}, domain.NewError(domain.E_PROGRAM, "act: boom")
	case "die":
		v.end()
		return domain.ActResult{}, errors.New("the VM ended")
	default:
		return domain.ActResult{Reason: "no action " + action}, nil
	}
}

func (v *VM) Dump(context.Context) (json.RawMessage, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	return json.Marshal(map[string][]string{"items": append([]string{}, v.items...)})
}

func (v *VM) NotifyWatch(domain.FsWatchEvent) {
	v.mu.Lock()
	defer v.mu.Unlock()
	v.events++
}

func (v *VM) Done() <-chan struct{} { return v.done }

func (v *VM) end() { v.once.Do(func() { close(v.done) }) }

func (v *VM) Stop(context.Context) error {
	v.end()
	return nil
}

// Ended reports whether the VM has stopped.
func (v *VM) Ended() bool {
	select {
	case <-v.done:
		return true
	default:
		return false
	}
}

// HostIO is a ports.HostIO that touches nothing. It fails calls whose path or command is "bad".
type HostIO struct {
	mu     sync.Mutex
	calls  []ports.HostCallContext
	closed []string
}

var _ ports.HostIO = (*HostIO)(nil)

func (h *HostIO) Execute(_ context.Context, call domain.HostCallName, raw json.RawMessage, hctx ports.HostCallContext) (any, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.calls = append(h.calls, hctx)
	if strings.Contains(string(raw), `"bad"`) {
		return nil, domain.NewError(domain.E_NOT_DECLARED, "bad is not declared")
	}
	if call == domain.CallFsWatch {
		return domain.FsWatchResult{WatchID: "w1"}, nil
	}
	return map[string]any{}, nil
}

func (h *HostIO) CloseWatches(sessionID string) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = append(h.closed, sessionID)
	return nil
}

// Calls returns the context of every call so far.
func (h *HostIO) Calls() []ports.HostCallContext {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.Clone(h.calls)
}

// Config is a ports.ConfigStore in memory.
type Config struct {
	mu       sync.Mutex
	settings *domain.Settings
	info     *ports.RunInfo
}

var _ ports.ConfigStore = (*Config)(nil)

func (c *Config) LoadSettings(context.Context) (domain.Settings, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.settings == nil {
		return domain.DefaultSettings(), nil
	}
	return *c.settings, nil
}

func (c *Config) PatchSettings(ctx context.Context, patch domain.SettingsPatch) (domain.Settings, error) {
	settings, _ := c.LoadSettings(ctx)
	settings, err := settings.Apply(patch)
	if err == nil {
		c.mu.Lock()
		c.settings = &settings
		c.mu.Unlock()
	}
	return settings, err
}

func (c *Config) LoadRunInfo(context.Context) (*ports.RunInfo, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.info, nil
}

func (c *Config) SaveRunInfo(_ context.Context, info ports.RunInfo) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.info = &info
	return nil
}

func (c *Config) ClearRunInfo(context.Context) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.info = nil
	return nil
}

func (s *Skills) unwatch() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onChange = nil
	return nil
}
