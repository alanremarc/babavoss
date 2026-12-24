// Tests renaming a baba and changing its avatar.
package voss

import (
	"context"
	"strings"
	"testing"
)

func TestRename(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	path := "/__api/babas/" + id + "/rename"
	if status, body := b.api(b.info, "POST", path, map[string]any{"name": "  Q3\n numbers "}); status != 200 || body != `{"ok":true,"babaId":"`+id+`","name":"Q3 numbers"}` {
		t.Fatalf("rename = %d %s", status, body)
	}
	b.expect(b.v, id, "v1", 0, 0)
	if res := b.close(b.v, id); !res.Saved { // a name is a change
		t.Fatalf("closed %+v", res)
	}
	if row := b.row(b.v, id); row == nil || row.Name != "Q3 numbers" || row.Title != "Counter" || !row.Saved {
		t.Fatalf("listed as %+v", row)
	}

	b.act(b.v, id, "inc", 0)
	if _, err := b.v.resetBaba(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.v, id); row.Name != "Q3 numbers" {
		t.Fatalf("a reset took the name: %+v", row)
	}
	b.close(b.v, id)

	if _, err := b.v.renameBaba(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.v, id); row.Name == "" || row.Name == "Q3 numbers" || row.Gen != 2 {
		t.Fatalf("after giving the name back: %+v", row)
	}
	if status, _ := b.api(b.info, "POST", path, map[string]any{"name": strings.Repeat("x", 81)}); status == 200 {
		t.Fatal("a name of any length was taken")
	}
}

func TestChangeAvatar(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	path := "/__api/babas/" + id + "/avatar"
	born := *b.row(b.v, id)

	if status, body := b.api(b.info, "POST", path, map[string]any{}); status != 200 || !strings.Contains(body, born.Name) {
		t.Fatalf("draw = %d %s", status, body)
	}
	drawn := *b.row(b.v, id)
	if drawn.Avatar == born.Avatar || drawn.Name != born.Name || drawn.Gen != 0 {
		t.Fatalf("drew %+v", drawn)
	}
	if res := b.close(b.v, id); !res.Saved || !b.saved(id).Chosen {
		t.Fatal("a chosen avatar is kept")
	}

	savedAt := b.saved(id).SavedAt
	if status, body := b.api(b.info, "POST", path, map[string]any{"svg": svgCalled("mine")}); status != 200 {
		t.Fatalf("set asleep = %d %s", status, body)
	}
	if row := b.row(b.v, id); b.avatar(row.Avatar) != svgCalled("mine") || row.UpdatedAt != savedAt {
		t.Fatalf("shown as %+v", row)
	}
	if status, body := b.api(b.info, "POST", path, map[string]any{"svg": "<b/>"}); status == 200 || !strings.Contains(body, "must be an SVG") {
		t.Fatalf("a bad image = %d %s", status, body)
	}

	// Its first name is enough for it to be as it was born, but not while it has another image.
	if _, err := b.v.renameBaba(context.Background(), id, "Ann"); err != nil {
		t.Fatal(err)
	}
	if res, err := b.v.renameBaba(context.Background(), id, ""); err != nil || res.Name != born.Name || !b.saved(id).Chosen {
		t.Fatalf("named %+v %v", res, err)
	}
}

func TestRenameRefusesATakenName(t *testing.T) {
	b := newCounterBench(t)
	one, two := b.open(b.v, ""), b.open(b.v, "")
	was := b.row(b.v, two).Name
	rename := func(id, name string) (int, string) {
		return b.api(b.info, "POST", "/__api/babas/"+id+"/rename", map[string]any{"name": name})
	}
	if status, body := rename(one, "Q3 numbers"); status != 200 {
		t.Fatalf("rename = %d %s", status, body)
	}
	for _, name := range []string{"Q3 numbers", "q3  NUMBERS", "q3-numbers"} {
		if status, body := rename(two, name); status != 400 || !strings.Contains(body, "taken by another baba of this voss") {
			t.Fatalf("rename to %q = %d %s", name, status, body)
		}
	}
	if row := b.row(b.v, two); row.Name != was {
		t.Fatalf("a refused name stayed: %+v", row)
	}
	if status, body := rename(one, "Q3 Numbers"); status != 200 { // its own name is free for it
		t.Fatalf("rename = %d %s", status, body)
	}
}
