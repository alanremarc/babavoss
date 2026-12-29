// The notebook store accepts only encrypted envelopes and keeps append-only local revisions.
package local

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type envelope struct {
	Version int    `json:"version"`
	Salt    string `json:"salt"`
	Nonce   string `json:"nonce"`
	Body    string `json:"body"`
}

func validSize(s string, min, max int) bool {
	b, e := base64.StdEncoding.Strict().DecodeString(s)
	return e == nil && len(b) >= min && len(b) <= max
}

func (a *Apps) vault(owner, name string, raw json.RawMessage) (any, error) {
	a.vaultMu.Lock()
	defer a.vaultMu.Unlock()
	dir := filepath.Join(a.Data, owner)
	if e := os.MkdirAll(dir, 0700); e != nil {
		return nil, e
	}
	files, e := os.ReadDir(dir)
	if e != nil {
		return nil, e
	}
	rev := 0
	for _, f := range files {
		if !strings.HasSuffix(f.Name(), ".sealed") {
			continue
		}
		n, e := strconv.Atoi(strings.TrimSuffix(f.Name(), ".sealed"))
		if e == nil && n > rev {
			rev = n
		}
	}
	path := func(n int) string { return filepath.Join(dir, fmt.Sprintf("%09d.sealed", n)) }
	var in struct {
		Revision int      `json:"revision"`
		Data     envelope `json:"data"`
	}
	if raw != nil && json.Unmarshal(raw, &in) != nil {
		return nil, errors.New("invalid notebook request")
	}
	switch name {
	case "revision":
		return rev, nil
	case "sealed":
		n := in.Revision
		if n == 0 {
			n = rev
		}
		if n < 0 || n > rev {
			return nil, domain.ErrInvalidInput
		}
		var data json.RawMessage
		if n > 0 {
			data, e = limitedFile(path(n), 4<<20)
			if e != nil || !json.Valid(data) {
				return nil, errors.New("unreadable revision")
			}
		}
		return map[string]any{"revision": rev, "data": data}, nil
	case "append":
		if in.Revision != rev {
			return nil, domain.ErrRevisionConflict
		}
		v := in.Data
		if v.Version != 1 || !validSize(v.Salt, 16, 16) || !validSize(v.Nonce, 12, 12) || !validSize(v.Body, 16, 2<<20) {
			return nil, domain.ErrInvalidInput
		}
		f, e := os.CreateTemp(dir, ".saving-*")
		if e != nil {
			return nil, e
		}
		defer os.Remove(f.Name())
		e = json.NewEncoder(f).Encode(v)
		if e == nil {
			e = f.Sync()
		}
		if err := f.Close(); e == nil {
			e = err
		}
		if e != nil {
			return nil, e
		}
		if e = os.Link(f.Name(), path(rev+1)); e != nil {
			if errors.Is(e, os.ErrExist) {
				return nil, domain.ErrRevisionConflict
			}
			return nil, e
		}
		d, e := os.Open(dir)
		if e != nil {
			return nil, e
		}
		defer d.Close()
		if e = d.Sync(); e != nil {
			return nil, e
		}
		return rev + 1, nil
	}
	return nil, errors.New("unknown notebook operation")
}
