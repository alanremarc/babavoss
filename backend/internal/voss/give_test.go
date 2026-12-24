// Tests for giving a firmware file: to nothing, and to a baba there is.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// give asks for POST /__api/give and expects the status.
func (b *counterBench) give(file, to string, status int) (contracts.ApiGiveResponse, string) {
	b.t.Helper()
	got, body := b.api(b.info, http.MethodPost, "/__api/give", contracts.ApiGiveRequest{File: file, To: to, HomeDir: b.home})
	if got != status {
		b.t.Fatalf("give %s to %q = %d %s, want %d", file, to, got, body, status)
	}
	var answer contracts.ApiGiveResponse
	if status == http.StatusOK {
		if err := json.Unmarshal([]byte(body), &answer); err != nil {
			b.t.Fatal(err)
		}
	}
	return answer, body
}

// file writes a firmware outside every skill folder.
func (b *counterBench) file(name, js string) string {
	b.t.Helper()
	file := filepath.Join(b.t.TempDir(), name)
	writeFile(b.t, file, []byte(js))
	return file
}

func TestGiveToNothingMakesABabaAndRemembersThePath(t *testing.T) {
	b := newCounterBench(t)
	file := b.file("tally.js", scopeJS("tally"))
	given, _ := b.give(file, "", http.StatusOK)
	if given.Skill != "tally" || given.Resumed || given.Status != contracts.BabaAwake || given.Version != core.BlobHash([]byte(scopeJS("tally"))) {
		t.Fatalf("given = %+v", given)
	}
	b.act(b.v, given.BabaID, "add", 0)
	if saved := b.saved(given.BabaID); saved.Version != given.Version || saved.Form != "test/1" || saved.Skill != "tally" || saved.Firmware != file {
		t.Fatalf("saved %+v", saved)
	}

	// Another voss on the same data folder knows it by name, beside what lies in the skill folders.
	data := b.v.dataDir
	if err := b.v.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}
	v, _ := b.start(data)
	listed, err := v.listSkills(context.Background(), b.home, contracts.ScopeAll)
	if err != nil || len(listed.Skills) != 2 || listed.Skills[0].Name != "counter" || listed.Skills[1].Name != "tally" || listed.Skills[1].Path != file {
		t.Fatalf("listed %+v, %v", listed, err)
	}
	if opened, err := v.openBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: b.home}); err != nil || opened.BabaID == given.BabaID {
		t.Fatalf("open tally = %+v, %v", opened, err)
	}
	other, err := v.listSkills(context.Background(), t.TempDir(), contracts.ScopeAll)
	if err != nil || len(other.Skills) != 1 || other.Skills[0].Name != "tally" {
		t.Fatalf("another folder knows %+v, %v", other, err)
	}
	if entries, err := os.ReadDir(b.home); err != nil || len(entries) != 1 {
		t.Fatalf("the voss wrote into the folder: %v, %v", entries, err)
	}
}

func TestABabaWithoutAScreenHasAPageThatSaysSo(t *testing.T) {
	b := newCounterBench(t)
	given, _ := b.give(b.file("tally.js", scopeJS("tally")), "", http.StatusOK)
	get := func(path string) *http.Response {
		return doReq(t, http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d%s", b.info.Port, path), fmt.Sprintf("tally.%s.localhost:%d", given.BabaID, b.info.Port), nil, nil)
	}
	res := get("/")
	body := readBodyString(t, res)
	if res.StatusCode != http.StatusOK || !strings.Contains(body, "no screen") || !strings.Contains(body, "baba:palette") {
		t.Fatalf("page = %d\n%.300s", res.StatusCode, body)
	}
	missing := get("/ui.js")
	if _ = readBodyString(t, missing); missing.StatusCode != http.StatusNotFound {
		t.Fatalf("a file that is not there = %d", missing.StatusCode)
	}
}

func TestAGivenFileOfASkillIsNotRemembered(t *testing.T) {
	b := newCounterBench(t)
	given, _ := b.give(b.firmware(), "", http.StatusOK)
	b.expect(b.v, given.BabaID, "v1", 0, 0)
	if paths, err := b.v.given.Paths(); err != nil || len(paths) != 0 {
		t.Fatalf("remembered %v, %v", paths, err)
	}
}

func TestGiveRefusesWhatIsNoFirmware(t *testing.T) {
	b := newCounterBench(t)
	broken := b.file("broken.js", `throw new Error("half a build")`)
	if _, body := b.give(broken, "", http.StatusUnprocessableEntity); !strings.Contains(body, "half a build") {
		t.Fatalf("a broken file: %s", body)
	}
	b.give(broken+".gone", "", http.StatusNotFound)
	b.give("firmware.js", "", http.StatusBadRequest)
	if given, err := b.v.given.Paths(); err != nil || len(given) != 0 {
		t.Fatalf("remembered %v, %v", given, err)
	}
}

func TestABabaOfAGivenFileFollowsTheFile(t *testing.T) {
	b := newCounterBench(t)
	old := b.open(b.v, "")
	b.act(b.v, old, "inc", 0)
	given, _ := b.give(b.file("mine.js", counterJS("mine", takesState)), "", http.StatusOK)
	b.expect(b.v, given.BabaID, "mine", 0, 0)
	b.expect(b.v, b.open(b.v, ""), "v1", 0, 0) // the folder's own skill of that name stands before a given file

	b.built(counterJS("v2", takesState))
	b.expect(b.v, old, "v2", 1, 1)
	b.expect(b.v, given.BabaID, "mine", 0, 0)
}

func TestGiveToABabaThatTakesIt(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1) // quiet, so only the running program knows it
	file := b.file("mine.js", counterJS("mine", takesState))
	given, _ := b.give(file, id, http.StatusOK)
	if given.BabaID != id || !given.Resumed || given.Gen != 1 {
		t.Fatalf("given = %+v", given)
	}
	b.expect(b.v, id, "mine", 2, 1)

	// It follows that file from now on, and the skill folder no longer.
	b.built(counterJS("v2", takesState))
	b.expect(b.v, id, "mine", 2, 1)
	writeFile(t, file, []byte(counterJS("mine 2", takesState)))
	b.v.firmwareChanged(file)
	b.expect(b.v, id, "mine 2", 2, 1)

	// With nothing at the path it waits, also while the folder has firmware of its name.
	if err := os.Remove(file); err != nil {
		t.Fatal(err)
	}
	b.v.firmwareChanged(file)
	b.expectWaits(id, "There is no firmware at "+file)
}

func TestGiveToABabaThatRefusesIt(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1)
	running := b.v.vmOf(b.v.liveBaba(id)).ID()
	file := b.file("mine.js", counterJS("mine", `throw new Error("no field m")`))
	for range 2 { // each time somebody asks, it is tried
		if _, body := b.give(file, id, http.StatusUnprocessableEntity); !strings.Contains(body, "refused the state: no field m") {
			t.Fatalf("refused with %s", body)
		}
	}
	if now := b.v.vmOf(b.v.liveBaba(id)).ID(); now != running {
		t.Fatal("the baba was started again")
	}
	if row := b.row(b.v, id); row.Waits != "" {
		t.Fatalf("a baba that runs is listed as waiting: %q", row.Waits)
	}
	b.expect(b.v, id, "v1", 2, 1)
	if skills, _ := b.v.listSkills(context.Background(), b.home, contracts.ScopeAll); len(skills.Skills) != 1 || skills.Skills[0].Path == file {
		t.Fatalf("listed %+v", skills)
	}
}

func TestGiveBringsBackABabaThatWaits(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.built(counterJS("v2", `throw new Error("cannot read it")`))
	b.expectWaits(id, "cannot read it")
	fixed := b.file("fixed.js", counterJS("fixed", takesState))
	if given, _ := b.give(fixed, id, http.StatusOK); given.Status != contracts.BabaAwake {
		t.Fatalf("given = %+v", given)
	}
	b.expect(b.v, id, "fixed", 1, 1)
	if saved := b.saved(id); saved.Firmware != fixed {
		t.Fatalf("saved %+v", saved)
	}

	// One that was closed while it waited stays asleep.
	other := b.file("other.js", counterJS("other", `throw new Error("cannot read it")`))
	writeFile(t, fixed, []byte(counterJS("fixed", `throw new Error("cannot read it")`)))
	b.v.firmwareChanged(fixed)
	b.expectWaits(id, "cannot read it")
	b.close(b.v, id)
	b.give(other, id, http.StatusUnprocessableEntity)
	if given, _ := b.give(b.file("late.js", counterJS("late", takesState)), id, http.StatusOK); given.Status != contracts.BabaAsleep {
		t.Fatalf("given = %+v", given)
	}
	if row := b.row(b.v, id); row.Waits != "" {
		t.Fatalf("listed as %+v", row)
	}
	b.expect(b.v, id, "late", 1, 1)
}

func TestGiveFirmwareOfAnotherName(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	name := b.row(b.v, id).Name
	file := b.file("tally.js", scopeJS("tally"))
	if given, _ := b.give(file, id, http.StatusOK); given.Skill != "tally" || given.Status != contracts.BabaAwake || given.Gen != 1 || given.Name != name {
		t.Fatalf("given = %+v", given)
	}
	if row := b.row(b.v, id); row.Skill != "tally" || !row.Open || row.Name != name {
		t.Fatalf("listed as %+v", row)
	}
	b.act(b.v, id, "add", 1)
	b.close(b.v, id)
	saved := b.saved(id)
	if saved.Skill != "tally" || fmt.Sprint(saved.State) != "map[n:2]" || saved.Version != core.BlobHash([]byte(scopeJS("tally"))) {
		t.Fatalf("saved %+v", saved)
	}

	// Asleep it takes another one just as well.
	if given, _ := b.give(b.firmware(), id, http.StatusOK); given.Skill != "counter" || given.Status != contracts.BabaAsleep {
		t.Fatalf("given = %+v", given)
	}
	b.expect(b.v, id, "v1", 2, 2)
}

func TestScreenChangeLeavesTheRunAlone(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	page := b.page(id)
	page.wait(t, "screen")
	version, running := b.saved(id).Version, b.v.vmOf(b.v.liveBaba(id)).ID()

	writeFile(t, filepath.Join(b.dir, "screen", "ui.js"), []byte("// new screen"))
	b.v.firmwareChanged(b.firmware())
	page.wait(t, "reload")
	if _, body := b.get(b.info, id, "/ui.js"); body != "// new screen" {
		t.Fatalf("the page got %q", body)
	}
	if now := b.v.vmOf(b.v.liveBaba(id)).ID(); now != running {
		t.Fatal("the program was started again for a change of its screen")
	}
	b.act(b.v, id, "inc", 1)
	if after := b.saved(id).Version; after != version {
		t.Fatalf("the version went from %s to %s", version, after)
	}
}

func TestAGivenFileBringsWhatLiesBesideIt(t *testing.T) {
	b := newCounterBench(t)
	file := b.file("mine.js", counterJS("mine", takesState))
	writeFile(t, filepath.Join(filepath.Dir(file), "screen", "index.html"), []byte("<html><head></head><body>mine</body></html>"))
	writeFile(t, filepath.Join(filepath.Dir(file), "avatar.svg"), []byte(svgCalled("mine")))
	given, _ := b.give(file, "", http.StatusOK)
	if _, body := b.get(b.info, given.BabaID, "/"); !strings.Contains(body, "mine</body>") {
		t.Fatalf("the page is %s", body)
	}
	if res, body := b.get(b.info, given.BabaID, "/avatar.svg"); body != svgCalled("mine") || res.Header.Get("Content-Type") != "image/svg+xml" {
		t.Fatalf("the avatar is %s (%s)", body, res.Header.Get("Content-Type"))
	}
	for _, path := range []string{"/mine.js", "/firmware.js", "/../mine.js", "/%2e%2e/mine.js"} {
		if res, body := b.get(b.info, given.BabaID, path); res.StatusCode == http.StatusOK || strings.Contains(body, "__baba") {
			t.Fatalf("the page got the firmware at %s: %d", path, res.StatusCode)
		}
	}
	if row := b.row(b.v, given.BabaID); b.avatar(row.BlueprintAvatar) != svgCalled("mine") {
		t.Fatalf("listed as %+v", row)
	}
}

func TestWatcherFollowsAGivenFile(t *testing.T) {
	home := t.TempDir()
	file := filepath.Join(t.TempDir(), "counter.js")
	writeFile(t, file, []byte(counterJS("v1", takesState)))
	v, _ := startTestVoss(t, Options{DefaultHomeDir: home})
	given, err := v.give(context.Background(), contracts.ApiGiveRequest{File: file, HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	b := &counterBench{t: t, home: home, v: v}
	b.act(v, given.BabaID, "inc", 0)
	writeFile(t, file, []byte(counterJS("v2", takesState)))
	pollUntil(t, 6*time.Second, 25*time.Millisecond, "the baba to run the new version", func() bool {
		return v.liveBaba(given.BabaID).facts().version() == core.BlobHash([]byte(counterJS("v2", takesState)))
	})
	b.expect(v, given.BabaID, "v2", 1, 1)
}
