// A baba as the voss holds it while it knows it: who it is, the VM that runs it, and the screens that show it.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// identity is who a baba is, apart from its state.
type identity struct {
	name   string
	avatar string
	chosen bool // by a person or an agent, after birth
}

// facts is what the voss knows of a baba besides its state.
type facts struct {
	identity
	homeDir  string // the folder it points at
	firmware string // the path of the file that runs it
	skill    string // what that firmware calls itself
	title    string // what it is about now
	change   *contracts.BabaChange
	program  *contracts.DiscoveredSkill // the firmware as its run read it, or the last one did
	waits    *waiting                   // set while no run could start
	wroteBy  *string                    // the version that wrote the body on disk, or nil when there is no body
	onlyHot  bool                       // an accepted change is not saved yet: a quiet one, or one whose save failed
}

// waiting is why no run of a baba could start.
type waiting struct {
	reason  string
	version string // of the firmware that could not run it, or "" when none was there
	// wanted says that the baba was to be awake, so it wakes as soon as its firmware changes. One that was closed
	// meanwhile stays asleep.
	wanted bool
}

// othersBody says whether the body on disk was written by another version than the one the baba runs.
func (f facts) othersBody() bool {
	return f.wroteBy != nil && *f.wroteBy != f.version()
}

// version names the firmware the baba runs, or "" before it first woke.
func (f facts) version() string {
	if f.program == nil {
		return ""
	}
	return f.program.Version
}

// liveBaba is a baba this voss has met. It stays while the baba sleeps, until nothing of the baba is left.
type liveBaba struct {
	id string

	// turn is held by whoever works on the baba: one view, action, run, or change at a time.
	turn chan struct{}

	mu          sync.Mutex
	known       facts
	screens     map[*screen]bool
	vm          contracts.VM
	cancelStart context.CancelFunc // set while a VM starts
	reloading   bool               // the voss asked the baba's pages to load again, and they have not come back yet
	forgotten   bool               // nothing of the baba is left, so this must not be used again
	leaveTimer  *time.Timer        // runs after the last screen left, until the baba no longer counts as shown
	usedAt      time.Time          // when something was last asked of the baba
	ops         []*operation
}

// facts returns what is known now.
func (b *liveBaba) facts() facts {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.known
}

// skill is what the baba's firmware calls itself.
func (b *liveBaba) skill() string { return b.facts().skill }

// isWanted says whether a baba that has no run was to be awake: its firmware could not run it, or a tab shows it.
func (b *liveBaba) isWanted() bool {
	waits := b.facts().waits
	return waits != nil && waits.wanted || len(b.openScreens()) > 0
}

// learn changes what is known.
func (b *liveBaba) learn(change func(known *facts)) {
	b.mu.Lock()
	defer b.mu.Unlock()
	change(&b.known)
}

// setTitle takes the title of the newest view. A view without one changes nothing.
func (b *liveBaba) setTitle(title string) {
	b.learn(func(known *facts) { known.title = cmp.Or(strings.TrimSpace(title), known.title) })
}

// setBirth fills in what the baba lacks. A name it already goes by stays.
func (b *liveBaba) setBirth(birth contracts.Birth) {
	b.learn(func(known *facts) {
		known.name = cmp.Or(known.name, birth.Name)
		known.avatar = cmp.Or(known.avatar, birth.Avatar)
	})
}

// take adopts who a sleeping baba is, its firmware, and its last change from its folder. One that was never saved keeps what
// it was born with.
func (b *liveBaba) take(saved *contracts.SavedBaba) {
	b.learn(func(known *facts) {
		if saved == nil {
			known.chosen, known.change = false, nil
			return
		}
		known.identity = identity{name: saved.Name, avatar: saved.Avatar, chosen: saved.Chosen}
		known.firmware, known.skill = saved.Firmware, saved.Skill
		known.title, known.change = saved.Title, saved.Change
	})
}

// envelope is the baba's state.json at gen, around a body, or around none when body is nil.
func (b *liveBaba) envelope(gen int, body *contracts.Found) contracts.SavedBaba {
	known := b.facts()
	if body == nil {
		body = &contracts.Found{}
	}
	return contracts.SavedBaba{
		SchemaVersion: 1,
		BabaID:        b.id,
		Skill:         known.skill,
		Name:          known.name,
		Avatar:        known.avatar,
		Chosen:        known.chosen,
		Title:         known.title,
		HomeDir:       known.homeDir,
		Firmware:      known.firmware,
		Gen:           gen,
		SavedAt:       nowISO(),
		Change:        known.change,
		Form:          body.Form,
		Version:       body.Version,
		State:         body.Body,
	}
}

// acquire waits for a turn with the baba. It fails when nothing of the baba is left by then, since its id may be another baba now.
func (b *liveBaba) acquire(ctx context.Context) error {
	select {
	case b.turn <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	b.mu.Lock()
	forgotten := b.forgotten
	b.mu.Unlock()
	if forgotten {
		b.release()
		return fmt.Errorf(`Baba "%s" was closed`, b.id)
	}
	return nil
}

func (b *liveBaba) acquireWithin(timeout time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return b.acquire(ctx) == nil
}

func (b *liveBaba) release() { <-b.turn }

// touch notes that the baba is in use now.
func (b *liveBaba) touch() {
	b.mu.Lock()
	b.usedAt = time.Now()
	b.mu.Unlock()
}

func (b *liveBaba) unusedFor() time.Duration {
	b.mu.Lock()
	defer b.mu.Unlock()
	return time.Since(b.usedAt)
}

func (b *liveBaba) hasOps() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return len(b.ops) > 0
}

func (b *liveBaba) openScreens() []*screen {
	b.mu.Lock()
	defer b.mu.Unlock()
	return slices.Collect(maps.Keys(b.screens))
}

func (b *liveBaba) stopLeaveTimer() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.leaveTimer != nil {
		b.leaveTimer.Stop()
		b.leaveTimer = nil
	}
}

// liveBaba returns a baba this voss has met, or nil.
func (v *Voss) liveBaba(babaID string) *liveBaba {
	v.liveMu.RLock()
	defer v.liveMu.RUnlock()
	return v.live[babaID]
}

func (v *Voss) liveBabas() []*liveBaba {
	v.liveMu.RLock()
	defer v.liveMu.RUnlock()
	return slices.Collect(maps.Values(v.live))
}

// meet returns the baba of an id, asleep when the voss did not know it. One it knows stays as it is.
func (v *Voss) meet(babaID, skill, homeDir, firmware string) *liveBaba {
	v.liveMu.Lock()
	defer v.liveMu.Unlock()
	baba, met := v.live[babaID]
	if !met {
		baba = &liveBaba{
			id:      babaID,
			known:   facts{homeDir: homeDir, firmware: firmware, skill: skill},
			turn:    make(chan struct{}, 1),
			screens: make(map[*screen]bool),
			usedAt:  time.Now(),
		}
		v.live[babaID] = baba
	}
	known := baba.facts()
	v.babas.Register(babaID, known.skill, known.homeDir, 0)
	return baba
}

// forget drops everything the voss holds of a baba of which nothing is left.
func (v *Voss) forget(babaID string) {
	v.liveMu.Lock()
	baba := v.live[babaID]
	delete(v.live, babaID)
	v.liveMu.Unlock()
	if baba != nil {
		baba.mu.Lock()
		baba.forgotten = true
		baba.mu.Unlock()
	}
	v.babas.Remove(babaID)
	v.cursors.ClearBaba(babaID)
	v.friction.Forget(babaID)
}

func (v *Voss) awake(babaID string) bool {
	return v.status(babaID) != contracts.BabaAsleep
}

// status says whether a baba is asleep, awake, or shown.
func (v *Voss) status(babaID string) contracts.BabaStatus {
	info, _ := v.babas.Get(babaID)
	return cmp.Or(info.Status, contracts.BabaAsleep)
}

// gen is a known baba's count of accepted changes, as far as the voss knows it.
func (v *Voss) gen(babaID string) int {
	info, _ := v.babas.Get(babaID)
	return info.Gen
}
