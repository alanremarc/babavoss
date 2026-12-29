// Audit reads, pruning and authority stay scoped independently of the view library.
package local

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func TestHistoryRetention(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "history.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	record := func(id, scope string) {
		e := domain.Invocation{ID: id, Scope: scope, Outcome: "completed"}
		if err := db.Save("invocation", id, e); err != nil {
			t.Fatal(err)
		}
	}
	record("external", "atlas-two")
	for n := range 110 {
		record(fmt.Sprint(n), "atlas")
	}
	record("linked", "atlas@branch")
	if err := db.Save("bookmark", "p", "kept"); err != nil {
		t.Fatal(err)
	}
	for _, limit := range []int{99, 2001} {
		if !errors.Is(db.retain("atlas", limit), domain.ErrInvalidInput) {
			t.Fatal(limit)
		}
	}
	h, err := db.history("atlas", "linked")
	if err != nil || len(h.Items) != 110 || h.Limit != 1000 {
		t.Fatal(h, err)
	}
	if err = db.retain("atlas", 100); err != nil {
		t.Fatal(err)
	}
	record("last", "atlas")
	h, err = db.history("atlas", "")
	if err != nil || len(h.Items) != 100 || h.Items[0].ID != "last" || h.Items[1].ID != "linked" || h.Limit != 100 {
		t.Fatal(h, err)
	}
	for _, pair := range [][2]string{{"bookmark", "p"}, {"invocation", "external"}} {
		if v, err := db.Read(pair[0], pair[1]); err != nil || string(v) == "null" {
			t.Fatal(pair, err)
		}
	}
	if v, err := db.Read("invocation", "0"); err != nil || string(v) != "null" {
		t.Fatal("oldest entry retained", err)
	}
}

func TestAuditGrantsAreIndependent(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	const bundle = `{"format":1,"code":"throw Error('must never run during discovery')","tools":{"history.list":{"description":"history","cli":true,"input":{},"output":"number","source":{"kind":"audit"}},"history.keep":{"description":"change","cli":true,"input":{"limit":"number"},"output":"number","source":{"kind":"retention"}}}}`
	writeFixture(t, filepath.Join(root, "skills/review/dist/tools.json"), bundle)
	prefix := filepath.Join(root, "dist/grants/project/skills/review")
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(bundle)))
	writeFixture(t, prefix+".sha256", digest)
	discover := func(want int) *Apps {
		apps, err := Discover(root, data)
		if err != nil || len(apps.Tools("project")) != want {
			t.Fatal(err, want)
		}
		return apps
	}
	discover(0)
	writeFixture(t, prefix+".audit.sha256", digest)
	apps := discover(1)
	op := apps.Tools("project")[0]
	if op.Name != "review.history.list" {
		t.Fatal(op.Name)
	}
	writeFixture(t, prefix+".retention.sha256", digest)
	discover(2)
	if err := os.Remove(prefix + ".audit.sha256"); err != nil {
		t.Fatal(err)
	}
	if _, err := apps.Execute(t.Context(), op, "", domain.Invocation{ID: "test"}, json.RawMessage("{}")); !errors.Is(err, domain.ErrToolDenied) {
		t.Fatal(err)
	}
}
