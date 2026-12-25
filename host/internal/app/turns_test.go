// Tests of what a session answers: views, differences, acts, host calls, history, and streams.
package app_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/app"
	"github.com/alanremarc/babavoss/host/internal/app/apptest"
	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// next returns the next event of a kind, and skips others.
func next(t *testing.T, stream <-chan ports.SessionStreamEvent, kind ports.SessionStreamEventKind) ports.SessionStreamEvent {
	t.Helper()
	timeout := time.After(5 * time.Second)
	for {
		select {
		case event, open := <-stream:
			if !open {
				t.Fatalf("the stream closed before %s", kind)
			}
			if event.Kind == kind {
				return event
			}
		case <-timeout:
			t.Fatalf("no %s came", kind)
		}
	}
}

func TestViewText(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	got := b.view("", nil)
	want := "kizi (board) / @ gen 1 — 1 items\n\nThe board of /\n\nItems: a\n  - add(text:string) — Add an item\n\n" +
		"Files changed: 0\n\nYou can also:\n  - clear — Remove every item"
	if !got.Full || got.Diff != nil || got.Text != want {
		t.Fatalf("got\n%s", got.Text)
	}
	// The screen and the text come from the same view, without the action the view does not offer.
	if len(got.View.Text) != 4 || !slices.Equal(got.View.Text[1].Actions, []string{"add"}) {
		t.Fatalf("got %+v", got.View.Text)
	}
}

func TestViewSince(t *testing.T) {
	b := newBench(t, func(cfg *app.Config) { cfg.ViewRingSize = 3 })
	b.board()
	b.view("", nil)
	b.act(add("a"))

	got := b.view("", ptr(0))
	if got.Full || got.Diff == nil || got.Diff.FromGen != 0 || got.Diff.ToGen != 1 || !strings.Contains(got.Text, "changes since gen 0") ||
		!strings.Contains(got.Text, "Items: a") || strings.Contains(got.Text, "The board of") {
		t.Fatalf("got %+v\n%s", got, got.Text)
	}
	if got := b.view("", ptr(1)); got.Full || !strings.Contains(got.Text, "(no changes)") {
		t.Fatalf("got\n%s", got.Text)
	}
	if got := b.view("/other", ptr(0)); !got.Full || got.Diff != nil {
		t.Fatal("nobody saw this route at gen 0")
	}
	if got := b.view("", ptr(9)); !got.Full {
		t.Fatal("gen 9 is not there yet")
	}
	for range 4 {
		b.act(add("b"))
	}
	if got := b.view("", ptr(0)); !got.Full || got.SinceGen == nil || strings.Contains(got.Text, "since") {
		t.Fatalf("gen 0 should have left the ring\n%s", got.Text)
	}

	events := b.store.Events(domain.EventView)
	if events[0].ViewBytes == 0 || events[0].DiffBytes != 0 || events[0].Actor != domain.ActorAgent || events[1].DiffBytes == 0 {
		t.Fatalf("logged %+v", events[:2])
	}
}

func TestAct(t *testing.T) {
	b := newBench(t)
	b.board()
	got := b.act(add("a"), ports.ActStep{Action: "go", Payload: map[string]any{"route": "/log"}}, add("b"))
	if !got.Result.OK || got.Result.Status != 200 || got.Gen != 3 || got.View.Route != "/log" || got.Conflict != nil {
		t.Fatalf("got %+v", got)
	}
	if s := b.get().Session; s.Gen != 3 || s.Route != "/log" || s.Title != "2 items" || b.store.State("kizi") != `{"items":["a","b"]}` {
		t.Fatalf("got %+v", s)
	}
	events := b.store.Events(domain.EventAct)
	if len(events) != 3 || events[0].GenBefore != 0 || events[0].GenAfter != 1 || events[0].Summary != "added a" || events[0].Status != 200 {
		t.Fatalf("logged %+v", events)
	}
}

func TestActRefusalStopsTheBatch(t *testing.T) {
	b := newBench(t)
	b.board()
	got := b.act(add("a"), ports.ActStep{Action: "add"}, add("c"))
	if got.Result.OK || got.Result.Status != 422 || got.Result.Reason != "text is missing" || got.Gen != 1 || got.View == nil {
		t.Fatalf("got %+v", got)
	}
	events := b.store.Events(domain.EventAct)
	if len(events) != 2 || events[1].Status != 422 || events[1].Reason != "text is missing" || events[1].GenBefore != events[1].GenAfter {
		t.Fatalf("logged %+v", events)
	}
}

func TestActConflict(t *testing.T) {
	b := newBench(t)
	b.board()
	b.view("", nil)
	b.act(add("a"))
	act := func(gen int) ports.ActOutcome {
		return must(b.Act(t.Context(), ports.ActCommand{Ref: "kizi", IfGen: &gen, Steps: []ports.ActStep{add("b")}}))(t)
	}
	got := act(0)
	if got.Conflict == nil || got.Conflict.ExpectedGen != 0 || got.Conflict.CurrentGen != 1 || got.Conflict.Diff == nil ||
		!strings.Contains(got.Conflict.Text, "changes since gen 0") || got.Conflict.View.Title != "1 items" {
		t.Fatalf("got %+v", got.Conflict)
	}
	if got := act(7); got.Conflict == nil || got.Conflict.Diff != nil {
		t.Fatalf("got %+v", got.Conflict)
	}
	events := b.store.Events(domain.EventAct)
	if last := events[len(events)-1]; last.Status != 409 || b.get().Session.Gen != 1 {
		t.Fatalf("logged %+v", last)
	}
	if got := act(1); got.Conflict != nil || got.Gen != 2 {
		t.Fatalf("got %+v", got)
	}
}

// A program that throws, or a write that cannot be saved, must leave nothing behind in the VM.
func TestFailedActIsForgotten(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Viewer: true}))(t)
	next(t, stream, ports.SessionEventViewChange)
	_, err := b.Act(t.Context(), ports.ActCommand{Ref: "kizi", Steps: []ports.ActStep{{Action: "crash"}}})
	wantCode(t, err, domain.E_PROGRAM, "boom")
	if got := b.view("", nil); got.Gen != 1 || got.View.Title != "1 items" {
		t.Fatalf("got %+v", got.View)
	}
	// The next event is the act's, not a reload, which would cost a page what the person has not sent yet.
	b.act(add("b"))
	if event := <-stream; event.Kind != ports.SessionEventViewChange || event.ViewChange.Gen != 2 {
		t.Fatalf("open screens got %+v", event)
	}

	full := errors.New("the disk is full")
	b.store.FailCommit = func(ports.MutationCommit) error { return full }
	if _, err := b.Act(t.Context(), ports.ActCommand{Ref: "kizi", Steps: []ports.ActStep{add("b")}}); !errors.Is(err, full) {
		t.Fatalf("got %v", err)
	}
	b.store.FailCommit = nil
	if got := b.view("", nil); got.Gen != 2 || got.View.Title != "2 items" {
		t.Fatalf("got %+v", got.View)
	}
	_, err = b.Act(t.Context(), ports.ActCommand{Ref: "kizi"})
	wantCode(t, err, domain.E_INVALID, "needs an action")
}

func TestResetAndUndo(t *testing.T) {
	b := newBench(t)
	b.board()
	_, err := b.UndoSession(t.Context(), "kizi", nil, "")
	wantCode(t, err, domain.E_NOT_FOUND, "no snapshot")
	b.act(add("a"), ports.ActStep{Action: "go", Payload: map[string]any{"route": "/log"}})

	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	next(t, stream, ports.SessionEventViewChange)
	reset := must(b.ResetSession(t.Context(), "kizi", domain.ActorPerson))(t)
	if s := reset.Session; s.Gen != 3 || s.Schema != "board/1" || s.Title != "0 items" || s.Route != "/" || !reset.CanUndo ||
		b.store.State("kizi") != `{"items":[]}` {
		t.Fatalf("got %+v", reset)
	}
	if got := next(t, stream, ports.SessionEventViewChange).ViewChange; got.Gen != 3 || got.View.Title != "0 items" {
		t.Fatalf("got %+v", got)
	}

	undone := must(b.UndoSession(t.Context(), "kizi", nil, ""))(t)
	if undone.Session.Gen != 4 || undone.Session.Title != "1 items" || b.store.State("kizi") != `{"items":["a"]}` {
		t.Fatalf("got %+v", undone)
	}
	next(t, stream, ports.SessionEventViewChange)
	must(b.UndoSession(t.Context(), "kizi", ptr(2), ""))(t)
	snapshots := must(b.ListSnapshots(t.Context(), "kizi"))(t)
	var kept []string
	for _, snapshot := range snapshots {
		kept = append(kept, string(snapshot.Reason)+string(snapshot.State))
	}
	if want := []string{`undo{"items":["a"]}`, `undo{"items":[]}`, `reset{"items":["a"]}`}; !slices.Equal(kept, want) {
		t.Fatalf("kept %q", kept)
	}
	_, err = b.UndoSession(t.Context(), "kizi", ptr(1), "")
	wantCode(t, err, domain.E_NOT_FOUND, "at gen 1")

	acts := b.store.Events(domain.EventAct)
	if got := acts[2]; got.Action != "reset" || got.Actor != domain.ActorPerson || got.GenBefore != 2 || got.GenAfter != 3 {
		t.Fatalf("logged %+v", got)
	}
}

func TestResetRepairsASessionThatDoesNotBoot(t *testing.T) {
	b := newBench(t)
	b.board()
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	b.store.SetState("kizi", "board/9", "v9", `{"new":1}`)
	if _, err := b.View(t.Context(), ports.ViewQuery{Ref: "kizi"}); err == nil {
		t.Fatal("it boots")
	}
	if got := must(b.ResetSession(t.Context(), "kizi", ""))(t).Session; got.Status != domain.StatusActive || got.Error != "" || got.Gen != 1 {
		t.Fatalf("got %+v", got)
	}
	// Going back to what cannot run is refused, and the session goes on.
	_, err := b.UndoSession(t.Context(), "kizi", nil, "")
	wantCode(t, err, domain.E_SCHEMA, "needs board/9")
	if got := b.get().Session; got.Status != domain.StatusActive || got.Gen != 1 {
		t.Fatalf("got %+v", got)
	}
}

func TestForkExportImport(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	must(b.ResetSession(t.Context(), "kizi", ""))(t)
	fork := must(b.ForkSession(t.Context(), "kizi", ptr(1), "copy"))(t)
	if fork.Session.Gen != 1 || b.store.State("copy") != `{"items":["a"]}` || b.store.State("kizi") != `{"items":[]}` {
		t.Fatalf("got %+v", fork)
	}
	if named := must(b.ForkSession(t.Context(), "kizi", nil, ""))(t); named.Session.Name == "" || named.Session.Gen != 2 {
		t.Fatalf("got %+v", named)
	}
	_, err := b.ForkSession(t.Context(), "kizi", ptr(9), "")
	wantCode(t, err, domain.E_NOT_FOUND, "at gen 9")

	exported := must(b.ExportSession(t.Context(), "copy"))(t)
	exported.Workdir = "/not/here"
	imported := must(b.ImportSession(t.Context(), exported))(t)
	if s := imported.Session; s.Name == "copy" || s.Gen != 1 || s.Workdir != "" || b.store.State(s.Name) != `{"items":["a"]}` {
		t.Fatalf("got %+v", s)
	}
	exported.Name = "elsewhere"
	if got := must(b.ImportSession(t.Context(), exported))(t).Session.Name; got != "elsewhere" {
		t.Fatalf("got %s", got)
	}
	_, err = b.ImportSession(t.Context(), domain.ExportedSession{Skill: "No"})
	wantCode(t, err, domain.E_INVALID, "skill")
}

func TestHostCallsAreLogged(t *testing.T) {
	b := newBench(t)
	b.board()
	call := func(name domain.HostCallName, params map[string]any) {
		b.act(ports.ActStep{Action: "call", Payload: map[string]any{"call": name, "params": params}})
	}
	call(domain.CallFsRead, map[string]any{"label": "read the notes", "path": "notes/a.md"})
	call(domain.CallFsRead, map[string]any{"path": "bad"})
	call(domain.CallExec, map[string]any{"label": "log in", "command": "login", "args": []string{"me", "hunter2"}})

	events := b.store.Events(domain.EventCall)
	if len(events) != 3 {
		t.Fatalf("logged %d calls", len(events))
	}
	if got := events[0]; got.Unnamed || got.Label != "read the notes" || got.Target != "notes/a.md" || got.Outcome != domain.OutcomeOK ||
		got.CauseOp != "act call" || got.CauseActor != domain.ActorAgent || got.SessionName != "kizi" {
		t.Fatalf("logged %+v", got)
	}
	if got := events[1]; !got.Unnamed || got.Outcome != domain.OutcomeFailed || !strings.Contains(got.Reason, "not declared") {
		t.Fatalf("logged %+v", got)
	}
	if got := events[2]; strings.Contains(got.Target, "hunter2") || got.Target != "login (arguments hidden)" {
		t.Fatalf("logged %+v", got)
	}
	if got := b.host.Calls()[0]; got.Paths == nil || len(got.Calls) != 2 || got.SessionName != "kizi" {
		t.Fatalf("called with %+v", got)
	}

	off := newBench(t, func(cfg *app.Config) { cfg.HostIO = nil })
	off.board()
	if got := off.act(ports.ActStep{Action: "call", Payload: map[string]any{"call": domain.CallNet, "params": map[string]any{"url": "https://x.y"}}}); got.Result.OK {
		t.Fatal("a call went through")
	}
	if got := off.store.Events(domain.EventCall)[0].Outcome; got != domain.OutcomeOff {
		t.Fatalf("logged %s", got)
	}
}

func TestWatchedFilePushesTheViewAtTheSameGen(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(ports.ActStep{Action: "call", Payload: map[string]any{"call": domain.CallFsWatch, "params": map[string]any{"path": "notes"}}})
	b.view("", nil)
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	next(t, stream, ports.SessionEventViewChange)
	commits := len(b.store.Commits())

	b.host.Calls()[0].EmitWatch(domain.FsWatchEvent{WatchID: "w1", Path: "notes/a.md", EventType: "change"})
	got := next(t, stream, ports.SessionEventViewChange).ViewChange
	if got.Gen != 1 || got.Diff == nil || got.Diff.ChangedFacts["events"] != 1 || !strings.Contains(got.Text, "Files changed: 1") {
		t.Fatalf("got %+v", got)
	}
	if len(b.store.Commits()) != commits || b.get().Session.Gen != 1 {
		t.Fatal("a watched file is no write")
	}
	if since := b.view("", ptr(1)); !since.Full || !strings.Contains(since.Text, "Files changed: 1") {
		t.Fatalf("a stateless --since read after a watch change must not hide the new view: %+v", since)
	}
}

func TestSubscribeView(t *testing.T) {
	b := newBench(t)
	b.board()
	root := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	log := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Route: "/log"}))(t)
	if first := next(t, root, ports.SessionEventViewChange).ViewChange; first.Gen != 0 || first.Diff != nil || first.View.Route != "/" {
		t.Fatalf("got %+v", first)
	}
	next(t, log, ports.SessionEventViewChange)
	b.act(add("a"))
	if got := next(t, root, ports.SessionEventViewChange).ViewChange; got.Gen != 1 || got.Diff == nil || got.View.Route != "/" {
		t.Fatalf("got %+v", got)
	}
	if got := next(t, log, ports.SessionEventViewChange).ViewChange; got.Gen != 1 || got.View.Route != "/log" {
		t.Fatalf("got %+v", got)
	}
	must(b.PatchSettings(t.Context(), domain.SettingsPatch{Appearance: ptr(domain.AppearanceDark)}))(t)
	if got := next(t, root, ports.SessionEventAppearance).Appearance; got.Appearance != domain.AppearanceDark {
		t.Fatalf("got %+v", got)
	}
}

func TestSubscribeToABrokenSession(t *testing.T) {
	b := newBench(t)
	b.board()
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	b.skills.Remove(apptest.Skill)
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Viewer: true}))(t)
	if got := next(t, stream, ports.SessionEventError).Error; got.Code != domain.E_PROGRAM {
		t.Fatalf("got %+v", got)
	}
	b.skills.Put(apptest.Bundle("v2", "board/1"))
	next(t, stream, ports.SessionEventReload)
}

func TestSubscribeGlobal(t *testing.T) {
	b := newBench(t)
	events := must(b.SubscribeGlobal(t.Context()))(t)
	id := b.board().Session.SessionID
	b.skills.Put(apptest.Bundle("v2", "board/1"))
	must(b.PatchSettings(t.Context(), domain.SettingsPatch{ShowStrip: ptr(false)}))(t)
	want := map[ports.SSEGlobalEvent]bool{
		{Type: ports.SessionsChanged, SessionID: id, Skill: apptest.Skill}: true,
		{Type: ports.AuditAppended, SessionID: id, Skill: apptest.Skill}:   true,
		{Type: ports.SkillsChanged, Skill: apptest.Skill}:                  true,
		{Type: ports.SettingsChanged}:                                      true,
	}
	timeout := time.After(5 * time.Second)
	for len(want) > 0 {
		select {
		case event := <-events:
			delete(want, event)
		case <-timeout:
			t.Fatalf("never came: %+v", want)
		}
	}
}

func TestJournal(t *testing.T) {
	b := newBench(t)
	id := b.board().Session.SessionID
	b.act(add("a"))
	entry := must(b.AddJournal(t.Context(), "kizi", "", " add is slow "))(t)
	if entry.SessionID != id || entry.Gen != 1 || entry.Hash != "v1" || entry.Text != "add is slow" || entry.AfterEventID == 0 {
		t.Fatalf("got %+v", entry)
	}
	if got := must(b.AddJournal(t.Context(), "board", "/work", "no undo"))(t); got.Skill != "board" || got.SessionID != "" || got.Workdir != "/work" {
		t.Fatalf("got %+v", got)
	}
	b.skills.Put(apptest.Bundle("v2", "board/1"))
	entries := must(b.QueryJournals(t.Context(), domain.JournalFilter{Skill: "board"}))(t)
	if len(entries) != 2 || !entries[0].Stale {
		t.Fatalf("got %+v", entries)
	}
	_, err := b.AddJournal(t.Context(), "nobody", "", "x")
	wantCode(t, err, domain.E_NOT_FOUND, "nobody")
	_, err = b.AddJournal(t.Context(), "kizi", "", " ")
	wantCode(t, err, domain.E_INVALID, "text")
}

func watchNotes() ports.ActStep {
	return ports.ActStep{Action: "call", Payload: map[string]any{"call": domain.CallFsWatch, "params": map[string]any{"path": "notes"}}}
}

func TestViewSinceAnUnknownGenIsWhole(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	if got := b.view("/other", ptr(1)); !got.Full || got.Diff != nil || strings.Contains(got.Text, "no changes") {
		t.Fatalf("nobody read this route at gen 1\n%s", got.Text)
	}
	if got := b.view("/other", ptr(1)); got.Full || !strings.Contains(got.Text, "(no changes)") {
		t.Fatalf("now it was read\n%s", got.Text)
	}

	// Another daemon on the same sessions remembers no view.
	b.stop()
	b.Engine = app.New(app.Config{Store: b.store, Config: b.config, Skills: b.skills, VM: b.vms, HostIO: b.host})
	if got := b.view("", ptr(1)); !got.Full || got.Diff != nil || !strings.Contains(got.Text, "Items: a") {
		t.Fatalf("got\n%s", got.Text)
	}
}

func TestANewGenIsKnownWithoutARead(t *testing.T) {
	b := newBench(t)
	b.board()
	silent := func(gen int) {
		t.Helper()
		if got := b.view("", &gen); got.Full || !strings.Contains(got.Text, "(no changes)") {
			t.Fatalf("gen %d: got\n%s", gen, got.Text)
		}
	}
	silent(0)
	b.act(add("a"))
	silent(1)
	must(b.ResetSession(t.Context(), "kizi", ""))(t)
	silent(2)
	must(b.UndoSession(t.Context(), "kizi", nil, ""))(t)
	silent(3)
}

// Whoever reads the view between a watched change and its event must not take the event away from an open stream.
func TestStreamsKeepWhatTheyWereToldApart(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(watchNotes())
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	next(t, stream, ports.SessionEventViewChange)
	for i := range 200 {
		b.host.Calls()[0].EmitWatch(domain.FsWatchEvent{WatchID: "w1", Path: "notes/a.md", EventType: "change"})
		b.view("", nil)
		got := next(t, stream, ports.SessionEventViewChange).ViewChange
		if got.Gen != 1 || got.Diff == nil || got.Diff.ChangedFacts["events"] != i+1 {
			t.Fatalf("change %d: got %+v", i+1, got)
		}
	}

	// A stream that joins later has its own past.
	late := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	if got := next(t, late, ports.SessionEventViewChange).ViewChange; got.Diff != nil {
		t.Fatalf("got %+v", got)
	}
	b.act(add("a"))
	for _, each := range []<-chan ports.SessionStreamEvent{stream, late} {
		if got := next(t, each, ports.SessionEventViewChange).ViewChange; got.Gen != 2 || got.Diff == nil || got.Diff.FromGen != 1 {
			t.Fatalf("got %+v", got)
		}
	}
}

func TestSubscribeToARouteThatCannotBeShown(t *testing.T) {
	b := newBench(t)
	b.board()
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Route: "/broken", Viewer: true}))(t)
	if got := next(t, stream, ports.SessionEventError).Error; got.Code != domain.E_PROGRAM || !strings.Contains(got.Message, "no such route") {
		t.Fatalf("got %+v", got)
	}
	if got := b.get().Session; got.Status != domain.StatusActive || got.Viewers != 1 {
		t.Fatalf("got %+v", got)
	}
}

func TestJournalNamesTheRunningBuild(t *testing.T) {
	b := newBench(t)
	b.board()
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	b.skills.Put(apptest.Bundle("v2", "board/1", "board/2"))
	b.view("", nil)
	if saved := must(b.store.GetSession(t.Context(), "kizi"))(t); saved.Hash != "v1" {
		t.Fatalf("the migration was saved before a write: %s", saved.Hash)
	}
	if got := must(b.AddJournal(t.Context(), "kizi", "", "slow"))(t); got.Hash != "v2" {
		t.Fatalf("got %+v", got)
	}

	// An imported session has run nowhere here, so the note is about the build it would run.
	imported := must(b.ImportSession(t.Context(), domain.ExportedSession{Skill: apptest.Skill, Name: "fresh"}))(t)
	if imported.Session.Hash != "" {
		t.Fatalf("got %+v", imported.Session)
	}
	if got := must(b.AddJournal(t.Context(), "fresh", "", "slow"))(t); got.Hash != "v2" {
		t.Fatalf("got %+v", got)
	}
	b.skills.Remove(apptest.Skill)
	if got := must(b.AddJournal(t.Context(), "fresh", "", "gone"))(t); got.Hash != "" {
		t.Fatalf("got %+v", got)
	}
}

func TestJournalIsStaleByTheBuildOfItsWorkdir(t *testing.T) {
	b := newBench(t)
	b.skills.PutIn("/work", apptest.Bundle("w1", "board/1"))
	must(b.AddJournal(t.Context(), "board", "", "everywhere"))(t)
	must(b.AddJournal(t.Context(), "board", "/work", "at work"))(t)
	stale := func() map[string]bool {
		t.Helper()
		found := map[string]bool{}
		for _, entry := range must(b.QueryJournals(t.Context(), domain.JournalFilter{}))(t) {
			found[entry.Text] = entry.Stale
		}
		return found
	}
	if got := stale(); len(got) != 2 || got["everywhere"] || got["at work"] {
		t.Fatalf("got %v", got)
	}
	b.skills.PutIn("/work", apptest.Bundle("w2", "board/1"))
	if got := stale(); got["everywhere"] || !got["at work"] {
		t.Fatalf("got %v", got)
	}
}
