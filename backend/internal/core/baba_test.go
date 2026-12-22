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

func kinds(notices []contracts.BabaNotice) []string {
	out := make([]string, len(notices))
	for i, n := range notices {
		out[i] = string(n.Kind) + ":" + n.BabaID
	}
	return out
}

func TestBabaRegistryIndependentBabasAndNotices(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())

	reg.Register("p-a1", "board", "/work", 0)
	reg.Register("p-b2", "board", "/work", 0)
	for _, id := range []string{"p-a1", "p-b2"} {
		if _, _, err := reg.Wake(id, "hl-"+id); err != nil {
			t.Fatalf("Wake %s failed: %v", id, err)
		}
		if effect, snap := reg.SetScreens(id, []string{"br-" + id}, true); effect == nil || snap.State != contracts.BabaStateBrowser {
			t.Fatalf("%s on a screen: effect=%+v snap=%+v", id, effect, snap)
		}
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

	if got := kinds(reg.DrainNotices()); !reflect.DeepEqual(got, []string{"opened_by_person:p-a1", "opened_by_person:p-b2"}) {
		t.Fatalf("notices = %v", got)
	}
	if len(reg.DrainNotices()) != 0 {
		t.Fatalf("expected empty notices after drain")
	}
}

func TestBabaRegistryStateFollowsRunnerAndScreens(t *testing.T) {
	reg := NewBabaRegistry(fixedClock())
	reg.Register("p-h9", "notes", "/work", 0)

	effect, snap, err := reg.Wake("p-h9", "hl-1")
	if err != nil || effect == nil || effect.To != contracts.BabaStateHeadless || effect.Reason != contracts.BabaTransitionOpenHeadless {
		t.Fatalf("Wake: effect=%+v err=%v", effect, err)
	}
	if snap.RunnerClientID == nil || *snap.RunnerClientID != "hl-1" || snap.Runtime != contracts.BabaRuntimeHeadless {
		t.Fatalf("awake snapshot = %+v", snap)
	}
	if again, kept, _ := reg.Wake("p-h9", "hl-2"); again != nil || *kept.RunnerClientID != "hl-1" {
		t.Fatalf("an awake baba keeps its VM: effect=%+v snap=%+v", again, kept)
	}
	if gen, err := reg.AdvanceGen("p-h9"); err != nil || gen != 1 {
		t.Fatalf("AdvanceGen = %d, err=%v", gen, err)
	}

	// The first tab changes the state, the second does not, and neither touches the VM or the gen.
	effect, snap = reg.SetScreens("p-h9", []string{"br-1"}, true)
	if effect == nil || effect.From != contracts.BabaStateHeadless || effect.To != contracts.BabaStateBrowser ||
		effect.Reason != contracts.BabaTransitionOpenBrowser || effect.Notice != contracts.BabaNoticeOpenedByPerson ||
		snap.Gen != 1 || *snap.RunnerClientID != "hl-1" {
		t.Fatalf("first screen: effect=%+v snap=%+v", effect, snap)
	}
	if effect, snap = reg.SetScreens("p-h9", []string{"br-1", "br-2"}, true); effect != nil || len(snap.ScreenClientIDs) != 2 {
		t.Fatalf("second screen: effect=%+v snap=%+v", effect, snap)
	}
	if effect, _ = reg.SetScreens("p-h9", []string{"br-2"}, true); effect != nil {
		t.Fatalf("one of two screens left: effect=%+v", effect)
	}

	// A VM that ends leaves the screens, so the next VM shows on them.
	if effect := reg.DropRunner("p-h9", "hl-other", contracts.BabaTransitionStopped); effect != nil {
		t.Fatalf("another VM cannot drop the baba: %+v", effect)
	}
	if effect := reg.DropRunner("p-h9", "hl-1", contracts.BabaTransitionStopped); effect == nil || effect.To != contracts.BabaStateClosed {
		t.Fatalf("DropRunner: %+v", effect)
	}
	if effect, snap, _ = reg.Wake("p-h9", "hl-3"); effect == nil || effect.To != contracts.BabaStateBrowser || len(snap.ScreenClientIDs) != 1 {
		t.Fatalf("woken under a screen: effect=%+v snap=%+v", effect, snap)
	}

	if _, ok := reg.NoteReload("p-h9"); !ok {
		t.Fatalf("expected NoteReload to succeed")
	}
	reg.DrainNotices()

	// A page the host asked to load again leaves and comes back without the agent hearing of a person.
	if effect, _ = reg.SetScreens("p-h9", nil, false); effect == nil || effect.Notice != "" || len(reg.DrainNotices()) != 0 {
		t.Fatalf("quiet leave: effect=%+v", effect)
	}
	reg.SetScreens("p-h9", []string{"br-4"}, false)
	effect, snap = reg.SetScreens("p-h9", nil, true)
	if effect == nil || effect.To != contracts.BabaStateHeadless || effect.Reason != contracts.BabaTransitionTabClose ||
		effect.Notice != contracts.BabaNoticeClosedByPerson || snap.Gen != 1 {
		t.Fatalf("last screen left: effect=%+v snap=%+v", effect, snap)
	}
	if got := kinds(reg.DrainNotices()); !reflect.DeepEqual(got, []string{"closed_by_person:p-h9"}) {
		t.Fatalf("notices = %v", got)
	}

	effect, asleep := reg.Sleep("p-h9", contracts.BabaTransitionClose)
	if effect == nil || asleep == nil || asleep.State != contracts.BabaStateClosed || asleep.RunnerClientID != nil || asleep.Gen != 1 {
		t.Fatalf("Sleep: effect=%+v snap=%+v", effect, asleep)
	}
	if len(reg.List(false)) != 0 || len(reg.List(true)) != 1 {
		t.Fatalf("a sleeping baba is listed only with the closed ones")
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
			_, _, _ = reg.Wake("p-conc", "hl-"+id)
			reg.SetScreens("p-conc", []string{id}, n%3 == 0)
			_, _ = reg.AdvanceGen("p-conc")
			_ = reg.List(true)
			_ = reg.PeekNotices()
			reg.DropRunner("p-conc", "hl-"+id, contracts.BabaTransitionStopped)
			reg.SetScreens("p-conc", nil, false)
		}(i)
	}
	wg.Wait()
}
