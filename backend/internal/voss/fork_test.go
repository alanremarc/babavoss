// Tests for forks: a new baba from the state of another.
package voss

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// fork asks for a fork and expects the status. A gen of nil forks the present state.
func (b *counterBench) fork(id string, gen *int, status int) (contracts.ApiOpenBabaResponse, string) {
	b.t.Helper()
	return b.ask("/__api/babas/"+id+"/fork", contracts.ApiForkBabaRequest{Gen: gen}, status)
}

// babaEvents returns what the log of a baba says about its status, the oldest first.
func (b *counterBench) babaEvents(id string) []contracts.AuditEvent {
	b.t.Helper()
	events, err := b.v.audit.Read(context.Background(), id)
	if err != nil {
		b.t.Fatal(err)
	}
	var found []contracts.AuditEvent
	for _, event := range events {
		if event.Kind == contracts.AuditKindBaba {
			found = append(found, event)
		}
	}
	return found
}

func (b *counterBench) expectNoOtherBaba(ids ...string) {
	b.t.Helper()
	res, err := b.v.listBabas(context.Background(), true, false)
	if err != nil || len(res.Babas) != len(ids) || len(b.v.liveBabas()) != len(ids) {
		b.t.Fatalf("there are %+v and %d live ones, %v, want only %v", res.Babas, len(b.v.liveBabas()), err, ids)
	}
	folders, err := os.ReadDir(filepath.Join(b.v.dataDir, "babas"))
	if err != nil && !os.IsNotExist(err) || len(folders) != len(ids) {
		b.t.Fatalf("folders %v, %v, want only %v", folders, err, ids)
	}
}

func TestForkOfThePresentState(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	if _, err := b.v.renameBaba(context.Background(), id, "Ledger"); err != nil {
		t.Fatal(err)
	}
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1) // quiet, so only the run knows it
	fork, _ := b.fork(id, nil, http.StatusOK)
	if fork.BabaID == id || fork.Tool != "counter" || fork.Gen != 1 || fork.Status != contracts.BabaAwake {
		t.Fatalf("fork = %+v", fork)
	}
	b.expect(b.v, fork.BabaID, "v1", 2, 1)

	from, of := b.saved(id), b.saved(fork.BabaID)
	if of.Form != from.Form || of.Version != from.Version || of.Firmware != from.Firmware || of.Folder != from.Folder || of.Gen != from.Gen {
		t.Fatalf("the fork is %+v\nof %+v", of, from)
	}
	if row := b.row(b.v, fork.BabaID); !row.Open || of.Chosen || of.Name != core.DefaultName(fork.BabaID, []string{"Ledger"}) || of.Avatar != core.DefaultAvatar(fork.BabaID) {
		t.Fatalf("born as %+v, listed as %+v", of, row)
	}

	// Each goes its own way.
	b.act(b.v, fork.BabaID, "inc", 1)
	b.expect(b.v, id, "v1", 2, 1)
	b.act(b.v, id, "inc", 1)
	b.act(b.v, id, "inc", 2)
	b.expect(b.v, fork.BabaID, "v1", 3, 2)
	if _, err := b.v.deleteBaba(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	b.close(b.v, fork.BabaID)
	b.expect(b.v, fork.BabaID, "v1", 3, 2)
}

func TestForkOfASleepingBabaLeavesItAsleep(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	fork, _ := b.fork(id, nil, http.StatusOK)
	b.expect(b.v, fork.BabaID, "v1", 1, 1)
	if status := b.v.status(id); status != contracts.BabaAsleep || b.claim(id) != nil {
		t.Fatalf("the origin is %s, claimed by %+v", status, b.claim(id))
	}
}

func TestForkOfABabaThatNeverChanged(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	fork, _ := b.fork(id, nil, http.StatusOK)
	b.expect(b.v, fork.BabaID, "v1", 0, 0)
	b.close(b.v, id)
	b.close(b.v, fork.BabaID)
	b.expectNoOtherBaba()
}

func TestForkAtAGen(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	if _, body := b.fork(id, intPtr(3), http.StatusNotFound); !strings.Contains(body, id+" has no snapshot") {
		t.Fatalf("without a snapshot: %s", body)
	}
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "inc", 1)
	if _, err := b.v.resetBaba(context.Background(), id); err != nil { // keeps gen 2
		t.Fatal(err)
	}
	b.act(b.v, id, "inc", 3)
	if _, body := b.fork(id, intPtr(1), http.StatusNotFound); !strings.Contains(body, "no snapshot of gen 1. It has: 2") {
		t.Fatalf("a gen that is not there: %s", body)
	}
	b.expectNoOtherBaba(id)

	fork, _ := b.fork(id, intPtr(2), http.StatusOK)
	b.expect(b.v, fork.BabaID, "v1", 2, 2)
	b.expect(b.v, id, "v1", 1, 4)
}

func TestARefusedForkLeavesNothing(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	before := b.babaEvents(id)
	b.built(counterJS("v2", `throw new Error("no field m")`))
	if _, body := b.fork(id, nil, http.StatusUnprocessableEntity); !strings.Contains(body, "No baba was made. ") || !strings.Contains(body, "no field m") {
		t.Fatalf("refused with %s", body)
	}
	b.expectNoOtherBaba(id)
	if after := b.babaEvents(id); len(after) != len(before) {
		t.Fatalf("the log of the origin got %+v", after[len(before):])
	}
}

func TestTheLogsNameBothEndsOfAFork(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	fork, _ := b.fork(id, nil, http.StatusOK)

	first := b.babaEvents(fork.BabaID)[0]
	if want := (contracts.ForkedBaba{BabaID: id, Name: b.row(b.v, id).Name, Gen: 1}); first.Reason != "fork" || first.Other == nil || *first.Other != want {
		t.Fatalf("the log of the fork starts with %+v, want %+v", first, want)
	}
	events := b.babaEvents(id)
	last := events[len(events)-1]
	if want := (contracts.ForkedBaba{BabaID: fork.BabaID, Name: fork.Name, Gen: 1}); last.Reason != "forked" || last.Other == nil || *last.Other != want {
		t.Fatalf("the log of the origin ends with %+v, want %+v", last, want)
	}
}

func TestForksMadeAtOnceHaveNamesOfTheirOwn(t *testing.T) {
	b := newCounterBench(t)
	b.built(withBirth(`() => ({ name: "Kuro" })`))
	id := b.open(b.v, "")
	const count = 6
	made := make(chan contracts.ApiOpenBabaResponse, count)
	for range count {
		go func() {
			fork, err := b.v.forkBaba(context.Background(), id, nil)
			if err != nil {
				t.Errorf("fork: %v", err)
			}
			made <- fork
		}()
	}
	names := map[string]bool{"Kuro": true}
	for range count {
		fork := <-made
		if fork.Name == "" || names[fork.Name] {
			t.Errorf("the name %q was taken", fork.Name)
		}
		names[fork.Name] = true
	}
}
