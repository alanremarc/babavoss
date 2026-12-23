// Tests the images of blueprints.
package voss

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func TestBlueprintAvatarFollowsItsFile(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	plain := *b.row(b.v, id)

	file := filepath.Join(filepath.Dir(b.dist), contracts.BlueprintAvatarFile)
	writeFile(t, file, []byte(svgCalled("drawn")))
	b.v.promptwareChanged("counter")
	row := b.row(b.v, id)
	if row.BlueprintAvatar == plain.BlueprintAvatar || b.avatar(row.BlueprintAvatar) != svgCalled("drawn") || row.Avatar != plain.Avatar {
		t.Fatalf("shown as %+v", row)
	}
	skills, err := b.v.listSkills(context.Background(), b.home, contracts.ScopeHome)
	if err != nil || b.avatar(skills.Skills[0].Avatar) != svgCalled("drawn") {
		t.Fatalf("%+v %v", skills, err)
	}

	// The baba keeps the image when its blueprint is gone.
	if err := os.RemoveAll(filepath.Dir(b.dist)); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.v, id); b.avatar(row.BlueprintAvatar) != svgCalled("drawn") {
		t.Fatalf("without a blueprint: %+v", row)
	}

	b.close(b.v, id)
	if _, err := b.v.deleteBaba(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if b.avatar("/__avatar/babas/"+id+".svg") != core.DefaultAvatar(id) {
		t.Fatal("a deleted baba has no image left")
	}
}
