// Package studioembed serves embedded Baba Studio UI assets and renders the zero-flash HTML entrypoint.
package studioembed

import (
	"embed"
	"encoding/json"
	"fmt"
	"math"
	"path"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

//go:embed assets/*
var Assets embed.FS

var mimeTypes = map[string]string{
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".wasm":  "application/wasm",
	".json":  "application/json; charset=utf-8",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".webp":  "image/webp",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".ttf":   "font/ttf",
	".txt":   "text/plain; charset=utf-8",
}

// ContentType is the MIME type of a file by its name.
func ContentType(name string) string {
	if contentType, ok := mimeTypes[strings.ToLower(path.Ext(name))]; ok {
		return contentType
	}
	return "application/octet-stream"
}

// RenderOptions configures the bootstrap JSON injected into the Studio HTML shell.
type RenderOptions struct {
	Port     int
	Token    string
	BootID   string
	VossName string
	// VossAddress is the voss as an address writes it, the first part of "voss/home/baba".
	VossAddress string
	Version     string
	Settings    contracts.StudioSettings
	Initial     any
}

// appearance is the part of the settings that decides how the page looks. The controls over host calls are not.
type appearance struct {
	contracts.StudioSettings
	Calls *struct{} `json:"calls,omitempty"`
}

type studioBootstrap struct {
	Port        int        `json:"port"`
	Token       string     `json:"token"`
	BootID      string     `json:"bootId"`
	VossName    string     `json:"vossName"`
	VossAddress string     `json:"vossAddress"`
	Version     string     `json:"version"`
	Settings    appearance `json:"settings"`
	Initial     any        `json:"initial,omitempty"`
}

// ServeAsset reads an embedded asset under assets/ by filename, rejecting path traversal.
// Returns asset bytes, MIME content-type, Cache-Control header value, and whether it was found.
func ServeAsset(rel string) ([]byte, string, string, bool) {
	if rel == "" ||
		strings.Contains(rel, "/") ||
		strings.Contains(rel, "\\") ||
		strings.Contains(rel, "..") ||
		strings.ContainsRune(rel, 0) {
		return nil, "", "", false
	}

	data, err := Assets.ReadFile("assets/" + rel)
	if err != nil {
		return nil, "", "", false
	}

	contentType, cacheControl := ContentType(rel), "no-store"
	if strings.HasPrefix(contentType, "font/") {
		cacheControl = "public, max-age=31536000, immutable"
	}
	return data, contentType, cacheControl, true
}

// PrePaintCSS gives a page its background before its own styles load, so that it does not flash.
const PrePaintCSS = `html,body{margin:0;background:var(--background,oklch(0.982 calc(clamp(0,var(--theme-tint,0),100)/100*0.0108) var(--theme-hue,0)));color-scheme:light}` +
	`html[data-theme="absolutely"],html[data-theme="absolutely"] body{background:var(--background,oklch(0.978 0.003 106))}` +
	`html.dark,html.dark body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}` +
	`html.dark[data-theme="absolutely"],html.dark[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}` +
	`@media(prefers-color-scheme:dark){html:not(.light),html:not(.light) body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}html:not(.light)[data-theme="absolutely"],html:not(.light)[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}}`

func colorSchemeMeta(mode contracts.AppearanceMode) string {
	switch mode {
	case "dark":
		return "dark"
	case "light":
		return "light"
	default:
		return "dark light"
	}
}

func safeThemeName(theme contracts.ThemePresetId) contracts.ThemePresetId {
	switch theme {
	case "neutral", "absolutely", "ocean", "dynamic":
		return theme
	default:
		return "neutral"
	}
}

func finiteOr(v, fallback float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return fallback
	}
	return v
}

func htmlThemeAttrs(s contracts.StudioSettings) string {
	var b strings.Builder
	switch s.Mode {
	case "dark":
		b.WriteString(` class="dark"`)
	case "light":
		b.WriteString(` class="light"`)
	}
	scale := finiteOr(s.Scale, 1)
	if scale <= 0 {
		scale = 1
	}
	hue := finiteOr(s.Hue, 0)
	tint := finiteOr(s.Tint, 0)
	vivid := finiteOr(s.Vivid, 0)
	fmt.Fprintf(&b, ` data-theme="%s" style="--theme-hue:%g;--theme-tint:%g;--theme-vivid:%g;--scale:%g"`, safeThemeName(s.Theme), hue, tint, vivid, scale)
	return b.String()
}

// RenderStudioHTML renders the zero-flash Baba Studio HTML entrypoint with bootstrap config.
func RenderStudioHTML(opts RenderOptions) string {
	payload := studioBootstrap{
		Port:        opts.Port,
		Token:       opts.Token,
		BootID:      opts.BootID,
		VossName:    opts.VossName,
		VossAddress: opts.VossAddress,
		Version:     opts.Version,
		Settings:    appearance{StudioSettings: opts.Settings},
		Initial:     opts.Initial,
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		// All fields are primitives/structs; Marshal cannot fail in practice.
		raw = []byte("{}")
	}
	bootstrapJSON := strings.ReplaceAll(string(raw), "<", `\u003c`)

	return fmt.Sprintf(`<!doctype html>
<html lang="en"%s>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="%s" />
  <style>%s</style>
  <title>babavoss</title>
  <script>
    window.__STUDIO__ = %s;
    (() => {
      const s = window.__STUDIO__.settings || {};
      const root = document.documentElement;
      const prefersDark = typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
      const dark = s.mode === "dark" || (s.mode !== "light" && prefersDark);
      root.classList.toggle("dark", dark);
      root.classList.toggle("light", !dark);
      root.style.colorScheme = dark ? "dark" : "light";
      root.dataset.theme = s.theme === "absolutely" ? "absolutely" : (s.theme || "neutral");
      root.style.setProperty("--theme-hue", String(Number(s.hue) || 0));
      root.style.setProperty("--theme-tint", String(Number(s.tint) || 0));
      root.style.setProperty("--theme-vivid", String(Number(s.vivid) || 0));
      root.dataset.mode = dark ? "dark" : "light";
      root.dataset.side = s.side === "right" ? "right" : "left";
      root.dataset.motion = s.motion === "reduced" ? "reduced" : "full";
      const scale = typeof s.scale === "number" && Number.isFinite(s.scale) ? s.scale : 1;
      root.dataset.scale = String(scale);
      root.style.setProperty("--scale", String(scale));
    })();
  </script>
  <link rel="stylesheet" href="/__studio/styles.css" />
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/__studio/main.js"></script>
</body>
</html>
`, htmlThemeAttrs(opts.Settings), colorSchemeMeta(opts.Settings.Mode), PrePaintCSS, bootstrapJSON)
}
