// Tests for the list of homes.
package stores

import (
	"context"
	"testing"
)

func TestHomeStoreCollisionSafeSlugs(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	store := NewFileHomeStore(paths)

	a, err := store.Touch(ctx, "/tmp/alpha/app", "")
	if err != nil {
		t.Fatalf("Touch alpha/app failed: %v", err)
	}
	b, err := store.Touch(ctx, "/tmp/beta/app", "")
	if err != nil {
		t.Fatalf("Touch beta/app failed: %v", err)
	}
	if a.Slug != "app" || b.Slug != "app-2" {
		t.Fatalf("slugs = (%q, %q), want (app, app-2)", a.Slug, b.Slug)
	}

	// Touching existing path updates timestamp without duplicating
	aAgain, err := store.Touch(ctx, "/tmp/alpha/app", "")
	if err != nil {
		t.Fatalf("Touch alpha/app again failed: %v", err)
	}
	if aAgain.Slug != "app" {
		t.Fatalf("aAgain.Slug = %q, want app", aAgain.Slug)
	}
	list, err := store.List(ctx)
	if err != nil || len(list) != 2 {
		t.Fatalf("List = (%+v, %v), want 2 entries", list, err)
	}

	gotB, err := store.GetBySlug(ctx, "app-2")
	if err != nil || gotB == nil || gotB.Path != "/tmp/beta/app" {
		t.Fatalf("GetBySlug(app-2) = (%+v, %v), want /tmp/beta/app", gotB, err)
	}
	gotByPath, err := store.GetByPath(ctx, "/tmp/beta/app")
	if err != nil || gotByPath == nil || gotByPath.Slug != "app-2" {
		t.Fatalf("GetByPath = (%+v, %v), want app-2", gotByPath, err)
	}

	removed, err := store.Remove(ctx, "app")
	if err != nil || !removed {
		t.Fatalf("Remove(app) = (%v, %v), want (true, nil)", removed, err)
	}
	removedAgain, err := store.Remove(ctx, "app")
	if err != nil || removedAgain {
		t.Fatalf("Remove(app) again = (%v, %v), want (false, nil)", removedAgain, err)
	}
	gotMissing, err := store.GetBySlug(ctx, "app")
	if err != nil || gotMissing != nil {
		t.Fatalf("GetBySlug(app) after remove = (%+v, %v), want (nil, nil)", gotMissing, err)
	}
	listAfter, err := store.List(ctx)
	if err != nil || len(listAfter) != 1 || listAfter[0].Slug != "app-2" {
		t.Fatalf("List after remove = (%+v, %v), want [app-2]", listAfter, err)
	}
}
