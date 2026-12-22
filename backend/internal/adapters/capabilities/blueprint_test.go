// Tests blueprint state on disk: its form, versions, stale and broken files, watching, and its audit trail.
package capabilities

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type blueprintBaba struct {
	t    *testing.T
	caps *DaemonHostCapabilities
	ctx  contracts.HostSyscallContext
	seen chan contracts.FsWatchEvent
}

func newBlueprintBaba(t *testing.T, caps *DaemonHostCapabilities, home, skill, id string) *blueprintBaba {
	t.Helper()
	b := &blueprintBaba{t: t, caps: caps, seen: make(chan contracts.FsWatchEvent, 16)}
	b.ctx = contracts.HostSyscallContext{
		BabaID: id, Skill: contracts.DiscoveredSkill{Name: skill}, HomeRoot: home,
		EmitWatchEvent: func(ev contracts.FsWatchEvent) { b.seen <- ev },
	}
	return b
}

func (b *blueprintBaba) call(method contracts.CapabilityName, params any) (any, contracts.HostErrorShape) {
	res, err := b.caps.Execute(context.Background(), method, params, b.ctx)
	shape, _ := ExtractErrorShape(err)
	return res, shape
}

func (b *blueprintBaba) read() contracts.BlueprintState {
	b.t.Helper()
	res, shape := b.call(contracts.CapBlueprintRead, nil)
	if shape.Code != "" {
		b.t.Fatalf("read: %+v", shape)
	}
	return res.(contracts.BlueprintState)
}

func (b *blueprintBaba) write(state any, version string) string {
	b.t.Helper()
	res, shape := b.call(contracts.CapBlueprintWrite, map[string]any{"state": state, "version": version})
	if shape.Code != "" {
		b.t.Fatalf("write: %+v", shape)
	}
	return res.(contracts.BlueprintWriteResult).Version
}

func (b *blueprintBaba) watch() {
	b.t.Helper()
	if _, shape := b.call(contracts.CapBlueprintWatch, nil); shape.Code != "" {
		b.t.Fatalf("watch: %+v", shape)
	}
}

func (b *blueprintBaba) hears(version string) {
	b.t.Helper()
	deadline := time.After(5 * time.Second)
	for {
		select {
		case ev := <-b.seen:
			if ev.Version == version {
				return
			}
		case <-deadline:
			b.t.Fatalf("%s never heard of version %q", b.ctx.BabaID, version)
		}
	}
}

func TestBlueprintStateIsSharedVersionedAndReadable(t *testing.T) {
	home, audit := t.TempDir(), newMemAuditLog()
	caps := NewDaemonHostCapabilities(audit, nil)
	defer caps.Close()
	one := newBlueprintBaba(t, caps, home, "notes", "one")
	two := newBlueprintBaba(t, caps, home, "notes", "two")

	if got := one.read(); got.State != nil || got.Version != "" {
		t.Fatalf("absent state should read as null without a version, got %+v", got)
	}
	version := one.write(map[string]any{"b": []any{1, "<x>"}, "a": map[string]any{}}, "")
	raw, err := os.ReadFile(filepath.Join(home, ".baba", "blueprints", "notes.json"))
	if err != nil {
		t.Fatal(err)
	}
	if want := "{\n  \"a\": {},\n  \"b\": [\n    1,\n    \"<x>\"\n  ]\n}\n"; string(raw) != want {
		t.Fatalf("file = %q, want %q", raw, want)
	}
	if got := two.read(); got.Version != version {
		t.Fatalf("sibling reads version %q, want %q", got.Version, version)
	}

	next := two.write(map[string]any{"a": 2}, version)
	if _, shape := one.call(contracts.CapBlueprintWrite, map[string]any{"state": 1, "version": version}); shape.Code != contracts.E_STALE {
		t.Fatalf("an old version should be refused with E_STALE, got %+v", shape)
	}
	if _, shape := one.call(contracts.CapBlueprintWrite, map[string]any{"version": next}); shape.Code != contracts.E_INVALID_REQUEST {
		t.Fatalf("a write without a state should be refused, got %+v", shape)
	}
	if again := two.write(map[string]any{"a": 2}, next); again != next {
		t.Fatalf("the same content should keep its version, got %q then %q", next, again)
	}

	events, _ := audit.Read(context.Background(), "two")
	last := events[len(events)-1]
	if last.CallKind != contracts.CallKindChange || last.Label != "Change blueprint state" || last.Target != ".baba/blueprints/notes.json" || last.Actor != contracts.AuditActorSystem {
		t.Fatalf("unexpected audit event %+v", last)
	}
}

func TestBlueprintStateChangeReachesSiblingsOnly(t *testing.T) {
	home, other := t.TempDir(), t.TempDir()
	caps := NewDaemonHostCapabilities(nil, nil)
	defer caps.Close()
	writer := newBlueprintBaba(t, caps, home, "notes", "writer")
	sibling := newBlueprintBaba(t, caps, home, "notes", "sibling")
	otherSkill := newBlueprintBaba(t, caps, home, "boards", "other-skill")
	otherHome := newBlueprintBaba(t, caps, other, "notes", "other-home")
	for _, b := range []*blueprintBaba{writer, sibling, otherSkill, otherHome} {
		b.watch() // no .baba folder exists yet
	}

	version := writer.write("first", "")
	sibling.hears(version)
	writer.hears(version)

	// What git does on a checkout: the folder goes, then comes back with other content.
	file := filepath.Join(home, ".baba", "blueprints", "notes.json")
	if err := os.RemoveAll(filepath.Join(home, ".baba")); err != nil {
		t.Fatal(err)
	}
	sibling.hears("")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("{\"from\": \"git\"}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	sibling.hears(sibling.read().Version)

	for _, b := range []*blueprintBaba{otherSkill, otherHome} {
		if got := b.read(); got.State != nil {
			t.Fatalf("%s should have its own state, got %+v", b.ctx.BabaID, got)
		}
		select {
		case ev := <-b.seen:
			t.Fatalf("%s should hear nothing, got %+v", b.ctx.BabaID, ev)
		default:
		}
	}
}

func TestBrokenBlueprintStateIsReportedAndKept(t *testing.T) {
	home := t.TempDir()
	caps := NewDaemonHostCapabilities(nil, nil)
	defer caps.Close()
	baba := newBlueprintBaba(t, caps, home, "notes", "one")
	version := baba.write("fine", "")
	file := filepath.Join(home, ".baba", "blueprints", "notes.json")

	for broken, want := range map[string]string{
		"{\n  \"a\": 1\n  \"b\": 2\n}\n": "line 3",
		"":                               "not valid JSON",
		"{\n<<<<<<< HEAD\n  \"a\": 1\n=======\n  \"a\": 2\n>>>>>>> x\n}\n": "git conflict",
	} {
		if err := os.WriteFile(file, []byte(broken), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, shape := baba.call(contracts.CapBlueprintRead, nil); shape.Code != contracts.E_BROKEN_STATE || !strings.Contains(shape.Message, want) {
			t.Fatalf("read of a broken file: %+v, want %q", shape, want)
		}
		if _, shape := baba.call(contracts.CapBlueprintWrite, map[string]any{"state": 1, "version": version}); shape.Code != contracts.E_BROKEN_STATE {
			t.Fatalf("write over a broken file: %+v", shape)
		}
		if raw, _ := os.ReadFile(file); string(raw) != broken {
			t.Fatalf("a broken file was overwritten: %q", raw)
		}
	}
}
