// Which voss runs a baba. Two on one computer, such as a service and a dev build, never run the same one at once.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Voss) ownClaim() contracts.RuntimeClaim {
	d.stateMu.RLock()
	defer d.stateMu.RUnlock()
	return contracts.RuntimeClaim{PID: os.Getpid(), StartedAt: d.startedAt.Format(isoMillisFormat), Port: d.boundPort}
}

// claimElsewhere returns the claim of another living voss on a baba, or nil when this one may run it.
func (d *Voss) claimElsewhere(homeDir, babaID string) *contracts.RuntimeClaim {
	claim := d.saves.Claim(homeDir, babaID)
	if claim == nil || *claim == d.ownClaim() || !vossLives(*claim) {
		return nil
	}
	return claim
}

// checkHere fails when another voss runs the baba.
func (d *Voss) checkHere(slot *babaRuntimeSlot) error {
	if d.awake(slot.babaID) {
		return nil
	}
	return runsElsewhere(slot.babaID, d.claimElsewhere(slot.getHomeDir(), slot.babaID))
}

// claim makes this voss the one that runs the baba. Caller holds the slot.
func (d *Voss) claim(slot *babaRuntimeSlot) error {
	if err := d.checkHere(slot); err != nil {
		return err
	}
	own := d.ownClaim()
	return d.saves.SetClaim(slot.getHomeDir(), slot.babaID, &own)
}

func runsElsewhere(babaID string, claim *contracts.RuntimeClaim) error {
	if claim == nil {
		return nil
	}
	return contracts.HostErrorShape{
		Code: contracts.E_RUNS_ELSEWHERE,
		Message: fmt.Sprintf(
			"Baba %q runs in another voss on this computer (http://localhost:%d/). Close it there to use it here.",
			babaID, claim.Port,
		),
	}
}

// vossLives says whether the voss that wrote a claim still runs. A process id can be used again by another program, so
// the voss itself is asked too. One that is too busy to answer counts as alive.
func vossLives(claim contracts.RuntimeClaim) bool {
	process, err := os.FindProcess(claim.PID)
	if claim.PID <= 0 || err != nil {
		return false
	}
	if err := process.Signal(syscall.Signal(0)); err != nil && !errors.Is(err, os.ErrPermission) {
		return false
	}

	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d/__api/ping", claim.Port), nil)
	if err != nil {
		return false
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return errors.Is(err, context.DeadlineExceeded)
	}
	defer res.Body.Close()
	var ping struct {
		StartedAt string `json:"startedAt"`
	}
	return json.NewDecoder(res.Body).Decode(&ping) == nil && ping.StartedAt == claim.StartedAt
}
