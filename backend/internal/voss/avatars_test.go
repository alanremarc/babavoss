// Tests the images of firmware.
package voss

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func TestFirmwareAvatarFollowsItsFile(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	plain := *b.row(b.v, id)

	file := filepath.Join(b.dir, contracts.FirmwareAvatarFile)
	writeFile(t, file, []byte(svgCalled("drawn")))
	b.v.firmwareChanged(b.firmware())
	row := b.row(b.v, id)
	if row.FirmwareAvatar == plain.FirmwareAvatar || b.avatar(row.FirmwareAvatar) != svgCalled("drawn") || row.Avatar != plain.Avatar {
		t.Fatalf("shown as %+v", row)
	}
	tools, err := b.v.listTools(context.Background(), b.folder, contracts.ScopeFolder)
	if err != nil || b.avatar(tools.Tools[0].Avatar) != svgCalled("drawn") {
		t.Fatalf("%+v %v", tools, err)
	}

	// The voss keeps no copy of it.
	if err := os.RemoveAll(b.dir); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.v, id); b.avatar(row.FirmwareAvatar) != core.DefaultMark("counter") {
		t.Fatalf("without firmware: %+v", row)
	}

	b.close(b.v, id)
	if _, err := b.v.deleteBaba(context.Background(), id); err != nil {
		t.Fatal(err)
	}
	if b.avatar("/__avatar/babas/"+id+".svg") != core.DefaultAvatar(id) {
		t.Fatal("a deleted baba has no image left")
	}
}
