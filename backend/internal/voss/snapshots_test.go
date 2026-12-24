// Tests for snapshots: when one is taken, and what opens it when it is put back.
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
	if _, err := b.v.resetBaba(context.Background(), id); err != nil {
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

	if res, _ := b.undo(id, -1, http.StatusOK); res.Gen != 5 || !res.CanUndo || res.Snapshot.Gen != 2 || res.Version != versionOf(counterJS("v1", takesState)) || res.Waits != "" {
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
	if _, err := b.v.renameBaba(context.Background(), id, "Other"); err != nil {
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
	if one := b.snapshots(id)[0]; one.Version != v1 {
		t.Fatalf("snapshot %+v, want it by %s", one, v1)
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

func TestUndoBootsTheFirmwareAtThePath(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	v3 := counterJS("v3", `if (s.n === 1) throw new Error("no field m"); n = s.n`)
	b.built(counterJS("v2", takesState))
	b.act(b.v, id, "inc", 1)
	b.built(v3)
	b.act(b.v, id, "inc", 2)
	b.expectSnapshots(id, "after two versions wrote", "2 version, 1 version")

	// It refuses: nothing changes, and the voss says who wrote the snapshot.
	file, running := filepath.Join(b.babaDir(id), "state.json"), b.v.vmOf(b.v.liveBaba(id)).ID()
	before, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	_, body := b.undo(id, 1, http.StatusUnprocessableEntity)
	for _, says := range []string{"refused the state: no field m", "`git cat-file -p " + versionOf(counterJS("v1", takesState)) + "`"} {
		if !strings.Contains(body, says) {
			t.Fatalf("refused with %s, want it to say %q", body, says)
		}
	}
	if after, _ := os.ReadFile(file); string(after) != string(before) || b.v.vmOf(b.v.liveBaba(id)).ID() != running {
		t.Fatal("a refused undo changed the baba")
	}
	b.expect(b.v, id, "v3", 3, 3)
	b.expectSnapshots(id, "after a refused undo", "2 version, 1 version")

	// It accepts: it goes on from the snapshot, and its first write keeps that once more.
	if res, _ := b.undo(id, 2, http.StatusOK); res.Version != versionOf(v3) || res.Snapshot.Version != versionOf(counterJS("v2", takesState)) || res.Waits != "" {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v3", 2, 4)
	b.act(b.v, id, "inc", 4)
	b.expectSnapshots(id, "after the write that followed", "4 version, 3 undo, 2 version, 1 version")
}

// What the voss says of a snapshot that its firmware refuses is enough to get that snapshot back.
func TestTheVersionOfASnapshotComesBackFromGit(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	b := newCounterBench(t)
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", b.folder, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return string(out)
	}
	git("init", "-q")
	git("add", ".")
	git("commit", "-qm", "v1")
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.reset(id)
	b.built(counterJS("v2", `throw new Error("no field m")`)) // it takes only a baba without a body
	b.act(b.v, id, "inc", 2)
	_, body := b.undo(id, 1, http.StatusUnprocessableEntity)
	_, rest, _ := strings.Cut(body, "git cat-file -p ")
	hash, _, _ := strings.Cut(rest, "`")

	b.built(git("cat-file", "-p", hash))
	if res, _ := b.undo(id, 1, http.StatusOK); res.Version != hash {
		t.Fatalf("undo = %+v", res)
	}
	b.expect(b.v, id, "v1", 1, 4)
}

func TestUndoKeepsTheFirmwareTheBabaWasGiven(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	file := b.file("tally.js", scopeJS("tally"))
	b.give(id, file, http.StatusOK)
	b.act(b.v, id, "add", 1)
	b.expectSnapshots(id, "after other firmware wrote", "1 version")
	if res, _ := b.undo(id, -1, http.StatusOK); res.Tool != "tally" || res.Gen != 3 || res.Version != versionOf(scopeJS("tally")) {
		t.Fatalf("undo = %+v", res)
	}
	if saved := b.saved(id); saved.Firmware != file || saved.Tool != "tally" || saved.Version != versionOf(counterJS("v1", takesState)) {
		t.Fatalf("saved %+v", saved)
	}
}

func TestResetAndUndoOfABabaThatWaits(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	refuses := counterJS("v2", `throw new Error("no field m")`)
	b.built(refuses)
	b.expectWaits(id, "no field m")
	res, err := b.v.resetBaba(context.Background(), id)
	if err != nil || res.Waits != "" || res.Gen != 2 || b.v.status(id) != contracts.BabaAwake {
		t.Fatalf("reset = %+v, %v; the baba is %s", res, err, b.v.status(id))
	}
	b.expect(b.v, id, "v2", 0, 2)

	// With no firmware at all it is cleared too, and says that it still waits.
	if err := os.Remove(b.firmware()); err != nil {
		t.Fatal(err)
	}
	if res, err := b.v.resetBaba(context.Background(), id); err != nil || !strings.Contains(res.Waits, "There is no firmware at "+b.firmware()) {
		t.Fatalf("reset = %+v, %v", res, err)
	}
	if _, body := b.undo(id, 1, http.StatusUnprocessableEntity); !strings.Contains(body, "There is no firmware at") {
		t.Fatalf("undo refused with %s", body)
	}
}
