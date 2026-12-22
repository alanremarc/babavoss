package core

import (
	"reflect"
	"sort"
	"sync"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func fixedClock() func() string {
	return func() string { return "2026-12-17T20:00:00Z" }
}

func TestBabaRegistryIndependentBabasAndNotices(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())

	reg.Register("p-a1", "board", "/work", 0)
	reg.Register("p-b2", "board", "/work", 0)

	a, err := reg.ConnectBrowser("p-a1", "br-1", false, true)
	if err != nil {
		t.Fatalf("ConnectBrowser p-a1 failed: %v", err)
	}
	b, err := reg.ConnectBrowser("p-b2", "br-2", false, true)
	if err != nil {
		t.Fatalf("ConnectBrowser p-b2 failed: %v", err)
	}

	if a.AssignedRole != contracts.LeaseRoleLeader || b.AssignedRole != contracts.LeaseRoleLeader {
		t.Fatalf("expected both babas to be leader: a=%q b=%q", a.AssignedRole, b.AssignedRole)
	}

	listed := reg.List(false)
	ids := make([]string, len(listed))
	for i, p := range listed {
		ids[i] = p.BabaID
	}
	sort.Strings(ids)
	if !reflect.DeepEqual(ids, []string{"p-a1", "p-b2"}) {
		t.Fatalf("listed ids = %v, want [p-a1 p-b2]", ids)
	}

	notices := reg.DrainNotices()
	gotNotices := make([]string, len(notices))
	for i, n := range notices {
		gotNotices[i] = string(n.Kind) + ":" + n.BabaID
	}
	if !reflect.DeepEqual(gotNotices, []string{"opened_by_person:p-a1", "opened_by_person:p-b2"}) {
		t.Fatalf("notices = %v", gotNotices)
	}
	if len(reg.DrainNotices()) != 0 {
		t.Fatalf("expected empty notices after drain")
	}
}

func TestBabaRegistryHeadlessToBrowserPromotion(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())
	reg.Register("p-h9", "notes", "/work", 0)

	woke, err := reg.WakeHeadless("p-h9", "hl-1")
	if err != nil {
		t.Fatalf("WakeHeadless failed: %v", err)
	}
	if woke.Effect == nil || woke.Effect.To != contracts.BabaStateHeadless {
		t.Fatalf("unexpected WakeHeadless effect: %+v", woke.Effect)
	}

	gen, err := reg.AdvanceGen("p-h9")
	if err != nil || gen != 1 {
		t.Fatalf("AdvanceGen = %d, err=%v", gen, err)
	}

	promoted, err := reg.ConnectBrowser("p-h9", "br-1", false, true)
	if err != nil {
		t.Fatalf("ConnectBrowser failed: %v", err)
	}
	if promoted.AssignedRole != contracts.LeaseRoleLeader || promoted.Effect == nil {
		t.Fatalf("unexpected promote result: %+v", promoted)
	}
	if promoted.Effect.From != contracts.BabaStateHeadless ||
		promoted.Effect.To != contracts.BabaStateBrowser ||
		promoted.Effect.Reason != contracts.BabaTransitionPromoteBrowser ||
		!promoted.Effect.DrainHeadless ||
		!promoted.Effect.StopHeadless ||
		promoted.Effect.DemoteClientID != "hl-1" ||
		promoted.Snapshot.Gen != 1 {
		t.Fatalf("unexpected promotion effect/snapshot: effect=%+v snap=%+v", promoted.Effect, promoted.Snapshot)
	}
}

func TestBabaRegistryFollowerStealFailoverAndReload(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())
	reg.Register("p-a1", "board", "/work", 0)

	r1, err := reg.ConnectBrowser("p-a1", "br-1", false, true)
	if err != nil || r1.AssignedRole != contracts.LeaseRoleLeader {
		t.Fatalf("expected br-1 leader, got %+v err=%v", r1, err)
	}
	r2, err := reg.ConnectBrowser("p-a1", "br-2", false, true)
	if err != nil || r2.AssignedRole != contracts.LeaseRoleFollower {
		t.Fatalf("expected br-2 follower, got %+v err=%v", r2, err)
	}

	stolen, err := reg.ConnectBrowser("p-a1", "br-2", true, true)
	if err != nil {
		t.Fatalf("steal failed: %v", err)
	}
	if stolen.AssignedRole != contracts.LeaseRoleLeader ||
		stolen.Effect == nil ||
		stolen.Effect.DemoteClientID != "br-1" ||
		!reflect.DeepEqual(stolen.Snapshot.FollowerClientIDs, []string{"br-1"}) {
		t.Fatalf("unexpected steal result: %+v", stolen)
	}

	afterClose := reg.DisconnectClient("p-a1", "br-2", contracts.BabaTransitionTabClose, true)
	if afterClose.Effect == nil || afterClose.Effect.PromoteClientID != "br-1" || afterClose.Snapshot == nil || afterClose.Snapshot.State != contracts.BabaStateBrowser {
		t.Fatalf("unexpected failover result: %+v", afterClose)
	}

	if _, ok := reg.NoteReload("p-a1"); !ok {
		t.Fatalf("expected NoteReload to succeed")
	}

	lastClose := reg.DisconnectClient("p-a1", "br-1", contracts.BabaTransitionTabClose, true)
	if lastClose.Snapshot == nil || lastClose.Snapshot.State != contracts.BabaStateClosed ||
		lastClose.Effect == nil || lastClose.Effect.Notice != contracts.BabaNoticeClosedByPerson {
		t.Fatalf("unexpected final close result: %+v", lastClose)
	}
}

func TestBabaRegistryConcurrentSafety(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())
	reg.Register("p-conc", "board", "/work", 0)

	var wg sync.WaitGroup
	for i := range 16 {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			id := "br-" + string(rune('a'+n))
			_, _ = reg.ConnectBrowser("p-conc", id, n%3 == 0, true)
			_, _ = reg.AdvanceGen("p-conc")
			_ = reg.List(true)
			_ = reg.PeekNotices()
			reg.DisconnectClient("p-conc", id, contracts.BabaTransitionTabClose, false)
		}(i)
	}
	wg.Wait()
}
