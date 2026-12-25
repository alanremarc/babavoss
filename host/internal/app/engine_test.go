// Tests of the life of sessions and their VMs: made, woken, migrated, broken, swept, and closed.
package app_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/alanremarc/babavoss/host/internal/app"
	"github.com/alanremarc/babavoss/host/internal/app/apptest"
	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type bench struct {
	*testing.T
	*app.Engine
	store  *apptest.Store
	skills *apptest.Skills
	vms    *apptest.Runner
	host   *apptest.HostIO
	config *apptest.Config
}

func newBench(t *testing.T, change ...func(*app.Config)) *bench {
	t.Helper()
	b := &bench{T: t, store: apptest.NewStore(), skills: apptest.NewSkills(), vms: &apptest.Runner{}, host: &apptest.HostIO{}, config: &apptest.Config{}}
	cfg := app.Config{Store: b.store, Skills: b.skills, VM: b.vms, HostIO: b.host, Config: b.config}
	for _, set := range change {
		set(&cfg)
	}
	b.Engine = app.New(cfg)
	t.Cleanup(b.stop)
	return b
}

func (b *bench) stop() {
	if err := b.Close(context.Background()); err != nil {
		b.Errorf("close: %v", err)
	}
}

// board makes a session named kizi.
func (b *bench) board() ports.SessionInfo {
	b.Helper()
	return must(b.CreateSession(b.Context(), ports.NewSession{Skill: apptest.Skill, Name: "kizi"}))(b.T)
}

func (b *bench) act(steps ...ports.ActStep) ports.ActOutcome {
	b.Helper()
	return must(b.Act(b.Context(), ports.ActCommand{Ref: "kizi", Steps: steps}))(b.T)
}

func (b *bench) view(route string, since *int) ports.ViewResult {
	b.Helper()
	return must(b.View(b.Context(), ports.ViewQuery{Ref: "kizi", Route: route, Since: since}))(b.T)
}

func (b *bench) get() ports.SessionInfo {
	b.Helper()
	return must(b.GetSession(b.Context(), "kizi"))(b.T)
}

func (b *bench) lastVM() *apptest.VM {
	vms := b.vms.VMs()
	return vms[len(vms)-1]
}

func add(text any) ports.ActStep {
	return ports.ActStep{Action: "add", Payload: map[string]any{"text": text}}
}

func must[T any](value T, err error) func(*testing.T) T {
	return func(t *testing.T) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return value
	}
}

func wantCode(t *testing.T, err error, code domain.ErrorCode, says string) {
	t.Helper()
	known, ok := errors.AsType[*domain.Error](err)
	if !ok || known.Code != code || !strings.Contains(known.Message, says) {
		t.Fatalf("got %v, want %s with %q", err, code, says)
	}
}

func eventually(t *testing.T, what string, done func() bool) {
	t.Helper()
	for deadline := time.Now().Add(5 * time.Second); !done(); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("never happened: %s", what)
		}
	}
}

func ptr[T any](value T) *T { return &value }

func TestCreateSession(t *testing.T) {
	b := newBench(t)
	info := b.board()
	s := info.Session
	if s.Name != "kizi" || s.Gen != 0 || s.Schema != "board/1" || s.Hash != "v1" || s.Title != "0 items" ||
		s.Status != domain.StatusActive || s.Source != "github:owner/repo/skills/board" || info.CanUndo {
		t.Fatalf("got %+v", info)
	}
	if got := b.store.State("kizi"); got != `{"items":[]}` {
		t.Fatalf("saved %s", got)
	}
	vm := b.store.Events(domain.EventVM)
	if len(vm) != 1 || vm[0].ToStatus != domain.StatusActive || vm[0].PRNGSeed == "" || vm[0].PRNGSeed != b.lastVM().Spec.Seed {
		t.Fatalf("logged %+v", vm)
	}

	made := must(b.CreateSession(t.Context(), ports.NewSession{Skill: apptest.Skill, Title: "Mine"}))(t)
	if made.Session.Name == "" || made.Session.Name == "kizi" || made.Session.Title != "Mine" {
		t.Fatalf("got %+v", made.Session)
	}
}

func TestCreateSessionFails(t *testing.T) {
	b := newBench(t)
	b.board()
	create := func(request ports.NewSession) error {
		_, err := b.CreateSession(t.Context(), request)
		return err
	}
	wantCode(t, create(ports.NewSession{Skill: "nope"}), domain.E_PROGRAM, "no built program")
	wantCode(t, create(ports.NewSession{Skill: apptest.Skill, Name: "KIZI"}), domain.E_CONFLICT, "taken")
	wantCode(t, create(ports.NewSession{Skill: apptest.Skill, Name: "list"}), domain.E_INVALID, "reserved")
	wantCode(t, create(ports.NewSession{Skill: apptest.Skill, Workdir: "here"}), domain.E_INVALID, "absolute")

	broken := apptest.Bundle("v2", "board/1")
	broken.Broken = "it throws on load"
	b.skills.Put(broken)
	wantCode(t, create(ports.NewSession{Skill: apptest.Skill}), domain.E_PROGRAM, "it throws on load")

	b.skills.Put(apptest.Bundle("v3", "board/1"))
	b.vms.FailBoot(domain.NewError(domain.E_PROGRAM, "boot: no"))
	wantCode(t, create(ports.NewSession{Skill: apptest.Skill, Name: "ghost"}), domain.E_PROGRAM, "boot: no")
	if sessions := must(b.ListSessions(t.Context(), ports.ListSessionsFilter{}))(t); len(sessions) != 1 {
		t.Fatalf("a session that did not boot stayed: %d sessions", len(sessions))
	}
}

func TestSkillNameIsNoSession(t *testing.T) {
	b := newBench(t)
	want := `"board" is a skill, not a session; run 'babavoss new board' or pick an existing session`
	_, err := b.View(t.Context(), ports.ViewQuery{Ref: "board"})
	wantCode(t, err, domain.E_SKILL_NAME, want)
	_, err = b.Act(t.Context(), ports.ActCommand{Ref: "board", Steps: []ports.ActStep{add("a")}})
	wantCode(t, err, domain.E_SKILL_NAME, want)
	_, err = b.GetSession(t.Context(), "board")
	wantCode(t, err, domain.E_SKILL_NAME, want)
	_, err = b.GetSession(t.Context(), "nobody")
	wantCode(t, err, domain.E_NOT_FOUND, "nobody")
}

func TestWakeAdoptsWithoutSaving(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	if err := b.UnloadSession(t.Context(), "kizi"); err != nil {
		t.Fatal(err)
	}
	if got := b.get().Session.Status; got != domain.StatusIdle {
		t.Fatalf("closed, but %s", got)
	}
	commits := len(b.store.Commits())
	if got := b.view("", nil); got.Gen != 1 || got.View.Title != "1 items" {
		t.Fatalf("got %+v", got)
	}
	if found := b.lastVM().Found(); found == nil || found.Schema != "board/1" || found.Hash != "v1" {
		t.Fatalf("booted from %+v", found)
	}
	if len(b.store.Commits()) != commits {
		t.Fatal("a boot that changed nothing was saved")
	}
}

func TestMigrationKeepsTheStateBeforeTheFirstWrite(t *testing.T) {
	for _, mode := range []string{"in_place", "clean_close", "hard_crash"} {
		b := newBench(t)
		b.board()
		must(0, b.UnloadSession(t.Context(), "kizi"))(t)
		b.store.SetState("kizi", "board/1", "v1", `{"list":"a,b"}`)
		b.skills.Put(apptest.Bundle("v2", "board/1", "board/2"))

		if got := b.view("", nil); got.Gen != 0 || got.Session.Session.Schema != "board/2" || got.View.Title != "2 items" {
			t.Fatalf("%s: got %+v", mode, got)
		}
		if got := b.store.State("kizi"); got != `{"list":"a,b"}` {
			t.Fatalf("%s: saved state changed before first write: %s", mode, got)
		}
		if b.get().CanUndo {
			t.Fatalf("%s: the snapshot comes with the first write", mode)
		}
		switch mode {
		case "clean_close":
			must(0, b.UnloadSession(t.Context(), "kizi"))(t)
		case "hard_crash":
			// Abandon the running engine without Close (simulating kill -9) and open a fresh engine on the same store.
			crashed := b.Engine
			t.Cleanup(func() { _ = crashed.Close(context.Background()) })
			b.Engine = app.New(app.Config{Store: b.store, Config: b.config, Skills: b.skills, VM: b.vms, HostIO: b.host})
		}
		b.act(add("c"))
		b.act(add("d"))
		if got := b.store.State("kizi"); got != `{"items":["a","b","c","d"]}` {
			t.Fatalf("%s: saved %s", mode, got)
		}
		snapshots := must(b.ListSnapshots(t.Context(), "kizi"))(t)
		if len(snapshots) != 1 || snapshots[0].Reason != domain.SnapshotMigration || snapshots[0].Schema != "board/1" ||
			snapshots[0].Hash != "v1" || string(snapshots[0].State) != `{"list":"a,b"}` {
			t.Fatalf("%s: kept %+v", mode, snapshots)
		}
	}
}

func TestUnsupportedSchemaIsRejectedBeforeBoot(t *testing.T) {
	b := newBench(t)
	b.board()
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	b.store.SetState("kizi", "board/3", "v9", `{"new":1}`)
	launched := len(b.vms.VMs())

	_, err := b.View(t.Context(), ports.ViewQuery{Ref: "kizi"})
	wantCode(t, err, domain.E_SCHEMA, "needs board/3")
	info := b.get()
	if info.Session.Status != domain.StatusError || info.Session.Error != "needs board/3" {
		t.Fatalf("got %+v", info.Session)
	}
	if len(b.vms.VMs()) != launched || b.store.State("kizi") != `{"new":1}` {
		t.Fatal("a VM ran or the state changed")
	}
	events := b.store.Events(domain.EventVM)
	if last := events[len(events)-1]; last.ToStatus != domain.StatusError || last.Reason != "needs board/3" {
		t.Fatalf("logged %+v", last)
	}

	// The build that knows the schema clears the error.
	b.skills.Put(apptest.Bundle("v3", "board/3"))
	b.view("", nil)
	if got := b.get().Session; got.Status != domain.StatusActive || got.Error != "" {
		t.Fatalf("got %+v", got)
	}
}

func TestBootFailureLeavesTheState(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	b.vms.FailBoot(domain.NewError(domain.E_PROGRAM, "boot: no"))
	_, err := b.View(t.Context(), ports.ViewQuery{Ref: "kizi"})
	wantCode(t, err, domain.E_PROGRAM, "boot: no")
	if got := b.get().Session; got.Status != domain.StatusError || got.Error != "boot: no" || got.Gen != 1 {
		t.Fatalf("got %+v", got)
	}
	if !b.lastVM().Ended() || b.store.State("kizi") != `{"items":["a"]}` {
		t.Fatal("the VM still runs or the state changed")
	}
	b.vms.FailBoot(nil)
	if got := b.view("", nil); got.Session.Session.Error != "" || got.View.Title != "1 items" {
		t.Fatalf("got %+v", got)
	}
}

func TestDistChangeRestartsAndTellsStreams(t *testing.T) {
	b := newBench(t)
	b.board()
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Viewer: true}))(t)
	next(t, stream, ports.SessionEventViewChange)
	old := b.lastVM()

	b.skills.Put(apptest.Bundle("v2", "board/2"))
	if got := next(t, stream, ports.SessionEventError).Error; got.Code != domain.E_SCHEMA || got.Message != "needs board/1" {
		t.Fatalf("got %+v", got)
	}
	if !old.Ended() {
		t.Fatal("the old VM still runs")
	}
	b.skills.Put(apptest.Bundle("v3", "board/1", "board/2"))
	if got := next(t, stream, ports.SessionEventReload).Reload; got.Gen != 0 {
		t.Fatalf("got %+v", got)
	}
	if got := b.get().Session; got.Hash != "v3" || got.Status != domain.StatusActive || got.Viewers != 1 {
		t.Fatalf("got %+v", got)
	}
}

func TestNewScreenKeepsTheVM(t *testing.T) {
	b := newBench(t)
	b.board()
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi", Viewer: true}))(t)
	bundle := apptest.Bundle("v1", "board/1")
	bundle.HasScreen = true
	b.skills.Put(bundle)
	next(t, stream, ports.SessionEventReload)
	if len(b.vms.VMs()) != 1 || b.lastVM().Ended() {
		t.Fatal("the VM was started again for the same program")
	}
}

func TestIdleSweep(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := newBench(t)
		b.board()
		ctx, leave := context.WithCancel(t.Context())
		stream := must(b.SubscribeView(ctx, ports.ViewSubscription{Ref: "kizi", Viewer: true}))(t)
		<-stream
		time.Sleep(time.Hour)
		if got := b.get().Session; got.Status != domain.StatusActive || got.Viewers != 1 {
			t.Fatalf("a watched session went idle: %+v", got)
		}
		leave()
		for range stream {
		}
		if got := b.get().Session.Viewers; got != 0 {
			t.Fatalf("%d viewers are left", got)
		}
		time.Sleep(10 * time.Minute)
		if got := b.get().Session.Status; got != domain.StatusActive {
			t.Fatalf("idle after 10 minutes: %s", got)
		}
		time.Sleep(10 * time.Minute)
		if got := b.get().Session.Status; got != domain.StatusIdle || !b.lastVM().Ended() {
			t.Fatalf("still %s", got)
		}
		b.stop() // inside the bubble, which waits for every goroutine
	})
}

func TestVMThatEndsByItself(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	if err := b.lastVM().Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
	eventually(t, "idle", func() bool { return b.get().Session.Status == domain.StatusIdle })
	if got := b.act(add("b")); got.Gen != 2 || b.store.State("kizi") != `{"items":["a","b"]}` {
		t.Fatalf("got %+v", got)
	}
}

func TestCloseEndsEverything(t *testing.T) {
	b := newBench(t)
	b.board()
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	global := must(b.SubscribeGlobal(t.Context()))(t)
	b.stop()
	if !b.lastVM().Ended() {
		t.Fatal("the VM still runs")
	}
	for range stream {
	}
	for range global {
	}
	_, err := b.View(t.Context(), ports.ViewQuery{Ref: "kizi"})
	wantCode(t, err, domain.E_TIMEOUT, "stopping")
}

func TestConcurrentActsKeepTheirOrder(t *testing.T) {
	b := newBench(t)
	b.board()
	var group sync.WaitGroup
	for range 40 {
		group.Go(func() {
			if _, err := b.Act(context.Background(), ports.ActCommand{Ref: "kizi", Steps: []ports.ActStep{add("x")}}); err != nil {
				t.Error(err)
			}
			if _, err := b.View(context.Background(), ports.ViewQuery{Ref: "kizi", Since: ptr(1)}); err != nil {
				t.Error(err)
			}
		})
	}
	group.Wait()
	if got := b.get().Session; got.Gen != 40 || got.Title != "40 items" {
		t.Fatalf("got gen %d, %s", got.Gen, got.Title)
	}
}

func TestDeleteAndRename(t *testing.T) {
	b := newBench(t)
	b.board()
	stream := must(b.SubscribeView(t.Context(), ports.ViewSubscription{Ref: "kizi"}))(t)
	renamed := must(b.RenameSession(t.Context(), "kizi", "Bobi"))(t)
	if renamed.Session.Name != "bobi" || renamed.Session.Status != domain.StatusActive {
		t.Fatalf("got %+v", renamed.Session)
	}
	must(0, b.DeleteSession(t.Context(), "bobi"))(t)
	for range stream {
	}
	if !b.lastVM().Ended() {
		t.Fatal("the VM still runs")
	}
	_, err := b.GetSession(t.Context(), renamed.Session.SessionID)
	wantCode(t, err, domain.E_NOT_FOUND, "")
}

func TestAClosedSessionComesBackWhenItIsOpenedOrChanged(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(add("a"))
	isClosed := func(want bool, when string) {
		t.Helper()
		if got := b.get().Session; got.Closed != want || got.Gen < 1 {
			t.Fatalf("%s: %+v", when, got)
		}
	}
	if got := must(b.CloseSession(t.Context(), "kizi"))(t).Session; !got.Closed || got.Status != domain.StatusIdle {
		t.Fatalf("got %+v", got)
	}
	b.view("", nil)
	isClosed(true, "somebody read it")
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	isClosed(true, "its VM ended")
	must(b.OpenSession(t.Context(), "kizi"))(t)
	isClosed(false, "opened")

	must(b.CloseSession(t.Context(), "kizi"))(t)
	b.act(add("b"))
	isClosed(false, "changed")
	must(b.CloseSession(t.Context(), "kizi"))(t)
	must(b.ResetSession(t.Context(), "kizi", ""))(t)
	isClosed(false, "reset")
	must(b.CloseSession(t.Context(), "kizi"))(t)
	if fork := must(b.ForkSession(t.Context(), "kizi", nil, ""))(t).Session; fork.Closed {
		t.Fatalf("a fork is closed: %+v", fork)
	}
}

func TestRestoreBringsASessionBackWithItsStateAndHistory(t *testing.T) {
	b := newBench(t)
	b.board()
	b.act(ports.ActStep{Action: "add", Payload: map[string]any{"text": "a"}})
	must(b.ResetSession(t.Context(), "kizi", ""))(t)
	before := b.get()
	must(0, b.DeleteSession(t.Context(), "kizi"))(t)
	must(b.CreateSession(t.Context(), ports.NewSession{Skill: before.Session.Skill, Name: "kizi"}))(t)

	restored := must(b.RestoreSession(t.Context(), "kizi"))(t)
	if restored.Session.SessionID != before.Session.SessionID || restored.Session.Gen != before.Session.Gen || !restored.CanUndo {
		t.Fatalf("got %+v, want %+v", restored, before)
	}
	if restored.Session.Name == "kizi" || !domain.IsValidSlug(restored.Session.Name) {
		t.Fatalf("the name was taken, and it came back as %q", restored.Session.Name)
	}
	_, err := b.RestoreSession(t.Context(), "kizi")
	wantCode(t, err, domain.E_NOT_FOUND, "")
}

func TestNewBuildClearsTheErrorOfASession(t *testing.T) {
	for _, restarted := range []bool{false, true} {
		b := newBench(t)
		b.board()
		b.act(add("a"))
		must(0, b.UnloadSession(t.Context(), "kizi"))(t)
		b.vms.FailBoot(domain.NewError(domain.E_PROGRAM, "boot: no"))
		_, err := b.View(t.Context(), ports.ViewQuery{Ref: "kizi"})
		wantCode(t, err, domain.E_PROGRAM, "boot: no")
		b.vms.FailBoot(nil)
		if restarted { // the new daemon has nothing of the session in memory
			b.stop()
			b.Engine = app.New(app.Config{Store: b.store, Config: b.config, Skills: b.skills, VM: b.vms, HostIO: b.host})
		}
		id := b.get().Session.SessionID
		global := must(b.SubscribeGlobal(t.Context()))(t)

		b.skills.Put(apptest.Bundle("v2", "board/1"))
		eventually(t, "the session runs", func() bool {
			got := b.get().Session
			return got.Status == domain.StatusActive && got.Error == "" && got.Hash == "v2"
		})
		if saved := must(b.store.GetSession(t.Context(), "kizi"))(t); saved.Error != "" || saved.Gen != 1 {
			t.Fatalf("restarted %v: saved %+v", restarted, saved)
		}
		timeout := time.After(5 * time.Second)
		for told := false; !told; {
			select {
			case event := <-global:
				told = event.Type == ports.SessionsChanged && event.SessionID == id
			case <-timeout:
				t.Fatalf("restarted %v: the HUD was not told", restarted)
			}
		}
	}
}

func TestNewBuildLeavesIdleSessionsAlone(t *testing.T) {
	b := newBench(t)
	b.board()
	must(0, b.UnloadSession(t.Context(), "kizi"))(t)
	failed := must(b.CreateSession(t.Context(), ports.NewSession{Skill: apptest.Skill, Name: "bobi"}))(t).Session.SessionID
	must(0, b.UnloadSession(t.Context(), "bobi"))(t)
	must(0, b.store.SetSessionError(t.Context(), failed, "boot: no", time.Now()))(t)
	b.skills.Put(apptest.Bundle("v2", "board/1"))
	eventually(t, "the failed session runs", func() bool {
		return must(b.GetSession(t.Context(), "bobi"))(t).Session.Status == domain.StatusActive
	})
	b.stop() // which waits for the move to the new build
	if got := len(b.vms.VMs()); got != 3 {
		t.Fatalf("%d VMs were launched, and the idle session needs none", got)
	}
}

// A wait is no viewer, but what it waits for may be a file that only the VM watches.
func TestWaitingStreamKeepsTheVM(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := newBench(t)
		b.board()
		ctx, leave := context.WithCancel(t.Context())
		stream := must(b.SubscribeView(ctx, ports.ViewSubscription{Ref: "kizi"}))(t)
		<-stream
		time.Sleep(time.Hour)
		if got := b.get().Session; got.Status != domain.StatusActive || got.Viewers != 0 {
			t.Fatalf("got %+v", got)
		}
		leave()
		for range stream {
		}
		time.Sleep(20 * time.Minute)
		if got := b.get().Session.Status; got != domain.StatusIdle {
			t.Fatalf("still %s", got)
		}
		b.stop() // inside the bubble, which waits for every goroutine
	})
}
