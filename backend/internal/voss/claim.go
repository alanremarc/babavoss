// Which voss runs a baba. Two on one computer, such as a service and a dev build, never run the same one at once.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (v *Voss) ownClaim() contracts.RuntimeClaim {
	v.runMu.RLock()
	defer v.runMu.RUnlock()
	return contracts.RuntimeClaim{PID: os.Getpid(), StartedAt: v.startedAt.Format(contracts.TimeLayout), Port: v.boundPort}
}

// claimElsewhere returns the claim of another living voss on a baba, or nil when this one may run it.
func (v *Voss) claimElsewhere(homeDir, babaID string) *contracts.RuntimeClaim {
	claim := v.saves.Claim(homeDir, babaID)
	if claim == nil || *claim == v.ownClaim() || !v.vossLives(*claim) {
		return nil
	}
	return claim
}

// checkHere fails when another voss runs the baba.
func (v *Voss) checkHere(baba *liveBaba) error {
	if v.awake(baba.id) {
		return nil
	}
	return runsElsewhere(baba.id, v.claimElsewhere(baba.facts().homeDir, baba.id))
}

// claim makes this voss the one that runs the baba. Caller has the turn.
func (v *Voss) claim(baba *liveBaba) error {
	if err := v.checkHere(baba); err != nil {
		return err
	}
	own := v.ownClaim()
	return v.saves.SetClaim(baba.facts().homeDir, baba.id, &own)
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
func (v *Voss) vossLives(claim contracts.RuntimeClaim) bool {
	if !v.machine.ProcessAlive(claim.PID) {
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
