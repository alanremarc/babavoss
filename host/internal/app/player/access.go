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

// OriginAccess shares the desktop prompt gate while separating grants for each exact origin.
type OriginAccess struct {
	*Access
	scope string
}

func (a *Access) At(origin string) *OriginAccess {
	return &OriginAccess{Access: a, scope: origin}
}

func (a *OriginAccess) digest(value string) string {
	// The grants of the earlier address have no scope in their digest, so none of them fits an origin.
	sum := sha256.Sum256([]byte(a.scope + "\x00" + value))
	return hex.EncodeToString(sum[:])
}

func (a *OriginAccess) Request(ctx context.Context, number string) (domain.BrowserGrant, error) {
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
		if err := a.Store.Remember(a.digest(g.Credential), g.Expires.Unix()); err != nil {
			return empty, err
		}
		return g, nil
	default:
		return empty, domain.ErrDenied
	}
}

func (a *OriginAccess) Temporary() domain.BrowserGrant {
	g := domain.BrowserGrant{Credential: rand.Text()}
	a.temporary.Store(a.digest(g.Credential), true)
	return g
}

func (a *OriginAccess) Valid(credential string) bool {
	if credential == "" {
		return false
	}
	id := a.digest(credential)
	if _, ok := a.temporary.Load(id); ok {
		return true
	}
	return a.Store.Remembered(id, time.Now().Unix())
}

func (a *OriginAccess) Revoke(credential string) error {
	id := a.digest(credential)
	if _, ok := a.temporary.LoadAndDelete(id); ok {
		return nil
	}
	return a.Store.Forget(id)
}
