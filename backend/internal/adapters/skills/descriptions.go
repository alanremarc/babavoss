// What each version of a firmware says of itself, asked once per version for as long as the voss runs.
package skills

import (
	"context"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// descriptions remembers the answer of every version it asked, also a failure.
type descriptions struct {
	describe contracts.DescribeFirmware

	mu    sync.Mutex
	known map[string]*description
}

type description struct {
	mu   sync.Mutex // held while the firmware is asked, so that nobody asks it a second time meanwhile
	done bool
	said contracts.Description
	err  error
}

// of returns what a version says of itself. first is true for the caller who asked it. An answer that was cut short because
// the caller left is not kept.
func (d *descriptions) of(ctx context.Context, version, name, code string) (said contracts.Description, first bool, err error) {
	d.mu.Lock()
	if d.known == nil {
		d.known = make(map[string]*description)
	}
	entry := d.known[version]
	if entry == nil {
		entry = &description{}
		d.known[version] = entry
	}
	d.mu.Unlock()

	entry.mu.Lock()
	defer entry.mu.Unlock()
	if entry.done {
		return entry.said, false, entry.err
	}
	said, err = d.describe(ctx, name, code)
	if ctx.Err() == nil {
		entry.done, entry.said, entry.err = true, said, err
	}
	return said, true, err
}
