// Notes belong to one project, carry their thread and stay on record after they are closed.
package local

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func TestNotes(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "voss.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	threads, _ := threadFixture(t)
	leave := func(scope, text, thread string) error {
		raw, _ := json.Marshal(map[string]string{"text": text, "thread": thread})
		return db.leaveNote(scope, raw)
	}
	for _, text := range []string{"", " \n", strings.Repeat("a", 601)} {
		if err := leave("voss", text, ""); !errors.Is(err, domain.ErrInvalidInput) {
			t.Fatal(len(text), err)
		}
	}
	if err := errors.Join(leave("voss", " The build hides its error. ", "t"), leave("other", "Elsewhere", "")); err != nil {
		t.Fatal(err)
	}
	list, err := db.notes(t.Context(), "voss", threads)
	if err != nil || len(list) != 1 || list[0].Text != "The build hides its error." || list[0].Title != "Port the reader" || list[0].Closed {
		t.Fatal(list, err)
	}
	id, _ := json.Marshal(map[string]string{"id": list[0].ID})
	if err := db.closeNote("other", id); !errors.Is(err, domain.ErrInvalidInput) {
		t.Fatal("another project closed the note", err)
	}
	if err := db.closeNote("voss", id); err != nil {
		t.Fatal(err)
	}
	// Notes read without T3 Code, only their threads have no names.
	list, err = db.notes(t.Context(), "voss", "")
	if err != nil || len(list) != 1 || !list[0].Closed || list[0].Title != "" {
		t.Fatal(list, err)
	}
}
