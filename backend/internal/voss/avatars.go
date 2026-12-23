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

// blueprintAvatars gives the image a skill's author drew, "" for none, and whether the home has the skill at all.
type blueprintAvatars func(homeDir, skill string) (svg string, found bool)

// blueprintAvatars answers for many babas at once and reads every home's blueprints one time.
func (v *Voss) blueprintAvatars(ctx context.Context) blueprintAvatars {
	byHome := make(map[string]map[string]string)
	return func(homeDir, skill string) (string, bool) {
		drawn, read := byHome[homeDir]
		if !read {
			drawn, _ = v.skills.Avatars(ctx, homeDir)
			byHome[homeDir] = drawn
		}
		svg, found := drawn[skill]
		return svg, found
	}
}

// drawnFor is the blueprint's image beside a baba: the blueprint's own as it is now, or the one the baba brought along.
func (v *Voss) drawnFor(homeDir, babaID, skill string, blueprints blueprintAvatars) string {
	if svg, found := blueprints(homeDir, skill); found {
		return svg
	}
	if code, _ := v.saves.Code(homeDir, babaID); code != nil {
		return code.Avatar
	}
	return ""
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
		svg = avatarOfBlueprint(id, v.drawnFor(homeDir, r.URL.Query().Get("baba"), id, v.blueprintAvatars(r.Context())))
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
