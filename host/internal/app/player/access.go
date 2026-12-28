// Browser access is granted by the desktop and checked on every protected request.
package player

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type Access struct {
	Dialog    ports.BrowserDialog
	Store     ports.GrantStore
	pending   sync.Mutex
	temporary sync.Map
}

var requestNumber = regexp.MustCompile(`^[0-9]{6}$`)

func digest(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

func (a *Access) Request(ctx context.Context, number string) (domain.BrowserGrant, error) {
	var empty domain.BrowserGrant
	if !requestNumber.MatchString(number) {
		return empty, domain.ErrNumber
	}
	if !a.pending.TryLock() {
		return empty, domain.ErrPending
	}
	defer a.pending.Unlock()
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	decision, err := a.Dialog.Decide(ctx, number)
	if ctx.Err() != nil {
		return empty, ctx.Err()
	}
	if err != nil {
		return empty, err
	}
	switch decision {
	case domain.AllowOnce:
		return a.Temporary(), nil
	case domain.AlwaysAllow:
		g := domain.BrowserGrant{Credential: rand.Text(), Expires: time.Now().Add(365 * 24 * time.Hour)}
		if err := a.Store.Remember(digest(g.Credential), g.Expires.Unix()); err != nil {
			return empty, err
		}
		return g, nil
	default:
		return empty, domain.ErrDenied
	}
}

func (a *Access) Temporary() domain.BrowserGrant {
	g := domain.BrowserGrant{Credential: rand.Text()}
	a.temporary.Store(digest(g.Credential), true)
	return g
}

func (a *Access) Valid(credential string) bool {
	if credential == "" {
		return false
	}
	id := digest(credential)
	if _, ok := a.temporary.Load(id); ok {
		return true
	}
	return a.Store.Remembered(id, time.Now().Unix())
}

func (a *Access) Revoke(credential string) error {
	id := digest(credential)
	if _, ok := a.temporary.LoadAndDelete(id); ok {
		return nil
	}
	return a.Store.Forget(id)
}
