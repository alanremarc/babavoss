// Tests for snapshots: when one is taken, and which version opens it when it is put back.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func versionOf(js string) string { return core.BlobHash([]byte(js)) }

// snapshots asks for the snapshots of a baba as a client does.
func (b *counterBench) snapshots(id string) []contracts.ApiSnapshot {
	b.t.Helper()
	status, body := b.api(b.info, http.MethodGet, "/__api/babas/"+id+"/snapshots", nil)
	var res contracts.ApiSnapshotsResponse
	if err := json.Unmarshal([]byte(body), &res); err != nil || status != http.StatusOK || res.BabaID != id {
		b.t.Fatalf("snapshots = %d %s", status, body)
	}
	return res.Snapshots
}

// expectSnapshots checks the gen and the reason of each snapshot, the newest first.
func (b *counterBench) expectSnapshots(id, when, want string) {
	b.t.Helper()
	var got []string
	for _, one := range b.snapshots(id) {
		got = append(got, fmt.Sprintf("%d %s", one.Gen, one.Reason))
	}
	if strings.Join(got, ", ") != want {
		b.t.Fatalf("%s the snapshots are %q, want %q", when, strings.Join(got, ", "), want)
	}
}

// undo asks for an undo as a client does, and expects the status. A negative gen names none.
func (b *counterBench) undo(id string, gen, status int) (contracts.ApiUndoResponse, string) {
	b.t.Helper()
	var req contracts.ApiUndoRequest
	if gen >= 0 {
		req.Gen = &gen
	}
	got, body := b.api(b.info, http.MethodPost, "/__api/babas/"+id+"/undo", req)
	if got != status {
		b.t.Fatalf("undo = %d %s, want %d", got, body, status)
	}
	var res contracts.ApiUndoResponse
	_ = json.Unmarshal([]byte(body), &res)
	return res, body
}

func (b *counterBench) reset(id string) {
	b.t.Helper()
	if _, err := b.v.resetBaba(context.Background(), id, ""); err != nil {
		b.t.Fatal(err)
	}
}

func TestSnapshotsBeforeResetAndUndo(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "inc", 1)
	b.act(b.v, id, "peek", 2)
	b.reset(id)
	b.expectSnapshots(id, "after a reset", "2 reset")
	b.expect(b.v, id, "v1", 0, 3)
	b.act(b.v, id, "inc", 3)

	if res, _ := b.undo(id, -1, http.StatusOK); res.Gen != 5 || !res.CanUndo || res.Snapshot.Gen != 2 || !res.Snapshot.Found || res.UpdateFailed != "" {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 3, 5) // the quiet change too
	b.expectSnapshots(id, "after an undo", "4 undo, 2 reset")
	b.undo(id, -1, http.StatusOK)
	b.expect(b.v, id, "v1", 1, 6)
	b.expectSnapshots(id, "after a second undo", "5 undo, 4 undo, 2 reset")

	// Any of them, also while the baba sleeps.
	b.close(b.v, id)
	b.undo(id, 2, http.StatusOK)
	b.expect(b.v, id, "v1", 3, 7)
	if _, body := b.undo(id, 3, http.StatusNotFound); !strings.Contains(body, "no snapshot of gen 3. It has: 6, 5, 4, 2") {
		t.Fatalf("undo to a gen without a snapshot: %s", body)
	}
	b.expect(b.v, id, "v1", 3, 7)
}

func TestNoSnapshotWithoutABody(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.reset(id)
	b.expectSnapshots(id, "after a reset of a new baba", "")
	b.act(b.v, id, "inc", 0)
	b.reset(id)
	b.reset(id)
	b.close(b.v, id)
	b.reset(id)
	b.expectSnapshots(id, "after resets with nothing in between", "1 reset")
	if res, _ := b.undo(id, -1, http.StatusOK); res.CanUndo {
		t.Fatalf("undo = %+v, want no snapshot of a clean baba", res)
	}
	b.expect(b.v, id, "v1", 1, 5)
	b.expectSnapshots(id, "after the undo of a clean baba", "1 reset")
}

func TestOnlyTheNewestSnapshotsAreKept(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	for gen := 0; gen < 24; gen += 2 {
		b.act(b.v, id, "inc", gen)
		b.reset(id)
	}
	kept := b.snapshots(id)
	if len(kept) != contracts.KeptSnapshots || kept[0].Gen != 23 || kept[len(kept)-1].Gen != 5 {
		t.Fatalf("kept %+v", kept)
	}
}

func TestSnapshotBeforeTheFirstWriteOfANewVersion(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	v1, v2, v3 := versionOf(counterJS("v1", takesState)), versionOf(counterJS("v2", takesState)), versionOf(counterJS("v3", takesState))

	// A new version that only looked leaves the body as it was, also when the baba sleeps or gets a name.
	b.built(counterJS("v2", takesState))
	b.expect(b.v, id, "v2", 1, 1)
	if _, err := b.v.renameBaba(context.Background(), id, "", "Other"); err != nil {
		t.Fatal(err)
	}
	b.close(b.v, id)
	b.expect(b.v, id, "v2", 1, 1)
	b.expectSnapshots(id, "before the first write", "")
	b.expectSaved(id, "test/1", v1, map[string]any{"n": 1})

	b.act(b.v, id, "inc", 1)
	b.expectSnapshots(id, "after the first write", "1 version")
	b.act(b.v, id, "inc", 2)
	b.expectSnapshots(id, "after the next write", "1 version")
	if one := b.snapshots(id)[0]; one.Version != v1 || one.Found {
		t.Fatalf("snapshot %+v, want it by %s, which is gone", one, v1)
	}
	b.expectSaved(id, "test/1", v2, map[string]any{"n": 3})

	// A quiet change that goes cold is a first write too. It moves gen on, since the snapshot has the gen of before.
	b.built(counterJS("v3", takesState))
	b.act(b.v, id, "peek", 3)
	b.close(b.v, id)
	b.expectSnapshots(id, "after a quiet first write", "3 version, 1 version")
	b.expectSaved(id, "test/1", v3, map[string]any{"n": 4})
	b.expect(b.v, id, "v3", 4, 4)
}

func TestUndoTakesTheVersionAtThePath(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.built(counterJS("v2", takesState))
	b.act(b.v, id, "inc", 1)
	b.build(counterJS("v1", takesState))
	if !b.snapshots(id)[0].Found {
		t.Fatal("the version at the path is not found")
	}
	if res, _ := b.undo(id, -1, http.StatusOK); res.Version != versionOf(counterJS("v1", takesState)) || !res.Snapshot.Found || res.UpdateFailed != "" {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 1, 3)
	b.built(counterJS("v3", takesState)) // nothing newer was left, so it goes on following
	b.expect(b.v, id, "v3", 1, 3)
}

func TestUndoTakesAKnownFirmwareAndItsName(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.give(b.file("tally.js", scopeJS("tally")), id, http.StatusOK)
	b.act(b.v, id, "add", 1)
	b.expectSnapshots(id, "after other firmware wrote", "1 version")
	if res, _ := b.undo(id, -1, http.StatusOK); res.Skill != "counter" || res.Gen != 3 || res.UpdateFailed != "" {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 1, 3)
	if code, _ := b.v.saves.Code(b.home, id); code.Path != filepath.Join(b.dist, "blueprint.js") {
		t.Fatalf("it follows %s", code.Path)
	}
	// And back again. The given file was never remembered for the home, so only the present code can try, and it accepts.
	if res, _ := b.undo(id, -1, http.StatusOK); res.Skill != "counter" || res.Snapshot.Found {
		t.Fatalf("second undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 2, 4)
}

// commitHome commits everything in the home, which becomes a repository first.
func (b *counterBench) commitHome(message string) {
	b.t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		b.t.Skip("git is not installed")
	}
	for _, args := range [][]string{{"init", "-q"}, {"add", "."}, {"commit", "-qm", message}} {
		cmd := exec.Command("git", append([]string{"-C", b.home, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			b.t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
}

func TestUndoTakesAVersionFromGitAndDoesNotFollowBack(t *testing.T) {
	b := newCounterBench(t)
	ui := filepath.Join(b.dist, "ui.js")
	writeFile(t, ui, []byte("// screen of v1"))
	b.commitHome("v1")
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)

	v1, v2 := counterJS("v1", takesState), counterJS("v2", takesState)
	writeFile(t, ui, []byte("// screen of v2"))
	b.built(v2)
	b.commitHome("v2")
	b.act(b.v, id, "inc", 1)
	if one := b.snapshots(id)[0]; !one.Found || one.Version != versionOf(v1) {
		t.Fatalf("snapshot %+v", one)
	}

	res, _ := b.undo(id, -1, http.StatusOK)
	if res.Version != versionOf(v1) || !res.Snapshot.Found || res.Gen != 3 || !strings.Contains(res.UpdateFailed, "undo left the new code") {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 1, 3)
	if _, body := b.get(b.info, id, "/ui.js"); body != "// screen of v1" {
		t.Fatalf("the page got %q", body)
	}

	// Neither a wake, nor a build of the same code, nor another voss takes the new version again.
	b.v.codeChanged("counter")
	b.expect(b.v, id, "v1", 1, 3)
	b.close(b.v, id)
	b.expect(b.v, id, "v1", 1, 3)
	b.close(b.v, id)
	other, _ := b.start(t.TempDir())
	b.expect(other, id, "v1", 1, 3)
	b.close(other, id)
	if row := b.row(b.v, id); !strings.Contains(row.UpdateFailed, "undo left the new code") {
		t.Fatalf("listed as %+v", row)
	}

	// It does when somebody asks, and an undo of that goes back again.
	b.act(b.v, id, "inc", 3)
	if res, err := b.v.reloadBaba(context.Background(), id, ""); err != nil || res.UpdateFailed != "" || res.Version != versionOf(v2) {
		t.Fatalf("reload = %+v, %v", res, err)
	}
	b.act(b.v, id, "inc", 4)
	b.undo(id, -1, http.StatusOK)
	b.expect(b.v, id, "v1", 2, 6)

	// Or when the file changes.
	b.built(counterJS("v3", takesState))
	b.expect(b.v, id, "v3", 2, 6)
}

func TestUndoWithoutTheVersionTriesThePresentOne(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.built(counterJS("v2", takesState))
	b.act(b.v, id, "inc", 1)
	b.built(counterJS("v3", `if (s.n === 1) throw new Error("no field m"); n = s.n`))
	b.act(b.v, id, "inc", 2)
	b.expectSnapshots(id, "after two versions wrote", "2 version, 1 version")

	// It refuses: nothing changes.
	file, running := filepath.Join(b.folder(id), "state.json"), b.v.vmOf(b.v.liveBaba(id)).ID()
	before, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	_, body := b.undo(id, 1, http.StatusUnprocessableEntity)
	if !strings.Contains(body, versionOf(counterJS("v1", takesState))+", could not be found") || !strings.Contains(body, "did not accept the baba's state: no field m") {
		t.Fatalf("refused with %s", body)
	}
	if after, _ := os.ReadFile(file); string(after) != string(before) || b.v.vmOf(b.v.liveBaba(id)).ID() != running {
		t.Fatal("a refused undo changed the baba")
	}
	b.expect(b.v, id, "v3", 3, 3)
	b.expectSnapshots(id, "after a refused undo", "2 version, 1 version")

	// It accepts: it goes on from the snapshot, and its first write keeps that once more.
	if res, _ := b.undo(id, 2, http.StatusOK); res.Snapshot.Found || res.Version != versionOf(counterJS("v3", `if (s.n === 1) throw new Error("no field m"); n = s.n`)) || res.UpdateFailed != "" {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v3", 2, 4)
	b.act(b.v, id, "inc", 4)
	b.expectSnapshots(id, "after the write that followed", "4 version, 3 undo, 2 version, 1 version")
}
