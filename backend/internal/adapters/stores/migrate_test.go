// Unit tests for the move of old saves from the data folder into their homes.
package stores

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// oldData is a data folder as versions before babas wrote it.
type oldData struct {
	t       *testing.T
	paths   DataPaths
	home    string
	store   *FileBabaStore
	homes   []string
	logs    []string
	savesAt string
}

func newOldData(t *testing.T) *oldData {
	o := &oldData{t: t, paths: ResolveDataDir(t.TempDir()), home: t.TempDir()}
	o.store = NewFileBabaStore(func() []string { return o.homes })
	o.savesAt = filepath.Join(o.paths.StateDir, "tasks", "saves")
	return o
}

func (o *oldData) old(kind, id, home string, gen int, savedAt, state string) {
	putFile(o.t, filepath.Join(o.paths.StateDir, "tasks", kind, id+oldSaveSuffix), fmt.Sprintf(
		`{"schemaVersion":1,"taskId":%q,"skill":"notes","title":"Notes","projectDir":%q,"gen":%d,"savedAt":%q,"state":%s}`,
		id, home, gen, savedAt, state,
	))
}

func (o *oldData) run() {
	o.logs = nil
	MigrateSaves(context.Background(), o.paths, o.store,
		func(dir string) { o.homes = append(o.homes, dir) },
		func(format string, args ...any) { o.logs = append(o.logs, fmt.Sprintf(format, args...)) },
	)
}

func (o *oldData) state(id string) *contracts.SaveEnvelope {
	o.t.Helper()
	env, err := o.store.Load(context.Background(), id)
	if err != nil {
		o.t.Fatal(err)
	}
	return env
}

func files(t *testing.T, root string) string {
	t.Helper()
	var out []string
	_ = filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err == nil && !entry.IsDir() {
			rel, _ := filepath.Rel(root, path)
			out = append(out, rel)
		}
		return nil
	})
	return strings.Join(out, " ")
}

func TestMigrationMovesOldSavesHomeAndRunsTwice(t *testing.T) {
	o := newOldData(t)
	o.old("saves", "used", o.home, 4, "2026-12-01T00:00:00.000Z", `{"n":4}`)
	o.old("resets", "used", o.home, 2, "2026-11-01T00:00:00.000Z", `{"n":2}`)
	o.old("resets", "cleared", o.home, 7, "2026-11-02T00:00:00.000Z", `{"n":7}`)
	o.old("saves", "untouched", o.home, 0, "2026-12-01T00:00:00.000Z", `{"n":0}`)
	o.old("saves", "homeless", filepath.Join(o.home, "gone"), 3, "2026-12-01T00:00:00.000Z", `{"n":3}`)
	putFile(t, filepath.Join(o.savesAt, "broken"+oldSaveSuffix), "{")
	putFile(t, filepath.Join(o.paths.StateDir, "tasks", "open.json"),
		fmt.Sprintf(`{"schemaVersion":1,"tasks":[{"taskId":"used","skill":"notes","projectDir":%q,"openedAt":"x"}]}`, o.home))

	if open, err := ReadOpenBabas(o.paths); err != nil || len(open) != 1 || open[0].BabaID != "used" || open[0].HomeDir != o.home {
		t.Fatalf("old open list read as (%+v, %v)", open, err)
	}

	o.run()
	check := func(when string) {
		t.Helper()
		if used := o.state("used"); used == nil || used.Gen != 4 || used.HomeDir != o.home || fmt.Sprint(used.State) != "map[n:4]" {
			t.Fatalf("%s: used = %+v", when, used)
		}
		if kept, err := o.store.LoadReset(context.Background(), "used"); err != nil || kept == nil || fmt.Sprint(kept.State) != "map[n:2]" {
			t.Fatalf("%s: kept = (%+v, %v)", when, kept, err)
		}
		if cleared := o.state("cleared"); cleared == nil || cleared.Gen != 8 || cleared.State != nil {
			t.Fatalf("%s: a baba that was reset = %+v, want a clean state one gen on", when, cleared)
		}
		if o.state("untouched") != nil {
			t.Fatalf("%s: an unchanged save became a baba", when)
		}
		if open, err := ReadOpenBabas(o.paths); err != nil || len(open) != 1 || open[0].BabaID != "used" {
			t.Fatalf("%s: open list = (%+v, %v)", when, open, err)
		}
		if got, want := files(t, o.paths.StateDir), "migrated/tasks/open.json migrated/tasks/resets/cleared.save.json migrated/tasks/resets/used.save.json "+
			"migrated/tasks/saves/untouched.save.json migrated/tasks/saves/used.save.json open.json "+
			"tasks/saves/broken.save.json tasks/saves/homeless.save.json"; got != want {
			t.Fatalf("%s: data folder holds\n%s\nwant\n%s", when, got, want)
		}
		if logs := strings.Join(o.logs, "\n"); len(o.logs) != 2 || !strings.Contains(logs, "broken") || !strings.Contains(logs, "no longer exists") {
			t.Fatalf("%s: logs = %q", when, o.logs)
		}
	}
	check("first run")
	o.run()
	check("second run")
}

func TestMigrationGoesOnAfterACrash(t *testing.T) {
	for _, crash := range []string{"after the home was written", "after the reset was moved"} {
		o := newOldData(t)
		o.old("saves", "used", o.home, 4, "2026-12-01T00:00:00.000Z", `{"n":4}`)
		o.old("resets", "used", o.home, 2, "2026-11-01T00:00:00.000Z", `{"n":2}`)
		save, reset := readFile(t, filepath.Join(o.savesAt, "used"+oldSaveSuffix)), filepath.Join(o.paths.StateDir, "tasks", "resets", "used"+oldSaveSuffix)
		kept := readFile(t, reset)
		o.run()
		if err := os.RemoveAll(filepath.Join(o.paths.StateDir, "migrated")); err != nil {
			t.Fatal(err)
		}
		putFile(t, filepath.Join(o.savesAt, "used"+oldSaveSuffix), save)
		if crash == "after the home was written" {
			putFile(t, reset, kept)
		}

		// The baba may have moved on before the next start.
		newer := *o.state("used")
		newer.Gen, newer.SavedAt = 5, "2026-12-02T00:00:00.000Z"
		if err := o.store.Save(context.Background(), newer); err != nil {
			t.Fatal(err)
		}
		o.run()
		if used := o.state("used"); used.Gen != 5 {
			t.Fatalf("%s: newer work was replaced: %+v", crash, used)
		}
		if left := files(t, filepath.Join(o.paths.StateDir, "tasks")); left != "" || len(o.logs) != 0 {
			t.Fatalf("%s: left %q, logs %q", crash, left, o.logs)
		}
	}
}

func TestMigrationKeepsBothSidesWhenTheOldSaveIsNewer(t *testing.T) {
	o := newOldData(t)
	o.homes = []string{o.home}
	if err := o.store.Save(context.Background(), envelopeIn(o.home, "used", 1)); err != nil { // saved on 2026-12-17
		t.Fatal(err)
	}
	o.old("saves", "used", o.home, 9, "2026-12-20T00:00:00.000Z", `{"n":9}`)
	o.run()
	if used := o.state("used"); used.Gen != 9 {
		t.Fatalf("used = %+v", used)
	}
	if raw := readFile(t, filepath.Join(o.paths.StateDir, "migrated", "used.replaced.json")); !strings.Contains(raw, `"gen": 1`) {
		t.Fatalf("the replaced state was not kept: %s", raw)
	}
}
