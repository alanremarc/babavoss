// The images of babas and blueprints, and where Studio finds them.
package voss

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const avatarPath = "/__avatar/"

func avatarVersion(svg string) string {
	sum := sha256.Sum256([]byte(svg))
	return hex.EncodeToString(sum[:6])
}

func avatarOfBaba(babaID, svg string) string {
	if svg == "" {
		return core.DefaultAvatar(babaID)
	}
	return svg
}

func avatarOfBlueprint(skill, svg string) string {
	if svg == "" {
		return core.DefaultMark(skill)
	}
	return svg
}

func babaAvatarURL(babaID, svg string) string {
	return fmt.Sprintf("%sbabas/%s.svg?v=%s", avatarPath, url.PathEscape(babaID), avatarVersion(avatarOfBaba(babaID, svg)))
}

func blueprintAvatarURL(homeDir, skill, svg string) string {
	query := url.Values{"v": {avatarVersion(avatarOfBlueprint(skill, svg))}}
	if homeDir != "" {
		query.Set("homeDir", homeDir)
	}
	return fmt.Sprintf("%sblueprints/%s.svg?%s", avatarPath, url.PathEscape(skill), query.Encode())
}

// drawnFor is the blueprint's image beside a baba, as its author drew it, or "" for none. Without a baba it is the one a
// folder knows by the name.
func (v *Voss) drawnFor(ctx context.Context, homeDir, babaID, name string) string {
	var skill *contracts.DiscoveredSkill
	if baba, err := v.knownBaba(ctx, babaID); err == nil && baba != nil {
		skill, _ = v.firmwareOf(ctx, baba)
	} else {
		skill, _ = v.skills.Find(ctx, homeDir, name)
	}
	if skill == nil {
		return ""
	}
	return skill.Avatar
}

// babaAvatar finds a baba's image, wherever the baba is. One that was deleted still shows the default for its id.
func (v *Voss) babaAvatar(ctx context.Context, babaID string) string {
	if baba := v.liveBaba(babaID); baba != nil && baba.facts().avatar != "" {
		return baba.facts().avatar
	}
	if saved, err := v.saves.Load(ctx, babaID); err == nil && saved != nil {
		return avatarOfBaba(babaID, saved.Avatar)
	}
	open, _ := v.open.get(babaID)
	return avatarOfBaba(babaID, open.Avatar)
}

func (v *Voss) serveAvatar(w http.ResponseWriter, r *http.Request) {
	kind, file, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, avatarPath), "/")
	id, isSVG := strings.CutSuffix(file, ".svg")
	if !isSVG || !core.IsValidSlug(id) {
		http.NotFound(w, r)
		return
	}
	svg := ""
	switch kind {
	case "babas":
		svg = v.babaAvatar(r.Context(), id)
	case "blueprints":
		homeDir := v.abs(r.URL.Query().Get("homeDir"))
		svg = avatarOfBlueprint(id, v.drawnFor(r.Context(), homeDir, r.URL.Query().Get("baba"), id))
	default:
		http.NotFound(w, r)
		return
	}

	version := avatarVersion(svg)
	header := w.Header()
	header.Set("Content-Type", "image/svg+xml; charset=utf-8")
	// Opened as a page of its own, an SVG could run scripts. As an image it never does.
	header.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("ETag", `"`+version+`"`)
	if r.URL.Query().Get("v") == version {
		header.Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		header.Set("Cache-Control", "no-cache")
	}
	if r.Header.Get("If-None-Match") == `"`+version+`"` {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	_, _ = w.Write([]byte(svg))
}
