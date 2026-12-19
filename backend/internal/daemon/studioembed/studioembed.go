// Package studioembed serves embedded Baba Studio UI assets and renders the zero-flash HTML entrypoint.
package studioembed

import (
	"embed"
	"encoding/json"
	"fmt"
	"math"
	"path"
	"path/filepath"
	"strings"
)

//go:embed assets/*
var Assets embed.FS

const defaultStudioVersion = "0.92.0"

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

// StudioSettings mirrors sdk/contracts/settings.ts StudioSettings JSON layout.
type StudioSettings struct {
	SchemaVersion int     `json:"schemaVersion"`
	Mode          string  `json:"mode"`
	Theme         string  `json:"theme"`
	Hue           float64 `json:"hue"`
	Tint          float64 `json:"tint"`
	Vivid         float64 `json:"vivid"`
	Side          string  `json:"side"`
	Motion        string  `json:"motion"`
	Scale          float64 `json:"scale"`
	Guardrails     string  `json:"guardrails"`
	WorkspaceIcon      string  `json:"workspaceIcon,omitempty"`
	WorkspaceColor     string  `json:"workspaceColor,omitempty"`
	WorkspaceIconColor string  `json:"workspaceIconColor,omitempty"`
}

// DefaultStudioSettings returns the default Baba Studio appearance and guardrails settings.
func DefaultStudioSettings() StudioSettings {
	return StudioSettings{
		SchemaVersion: 1,
		Mode:          "system",
		Theme:         "neutral",
		Hue:           0,
		Tint:          0,
		Vivid:         0,
		Side:          "left",
		Motion:        "full",
		Scale:         1,
		Guardrails:    "audit",
	}
}

// RenderOptions configures the bootstrap JSON injected into the Studio HTML shell.
type RenderOptions struct {
	Port       int
	Token      string
	BootID     string
	ProjectDir string
	Version    string
	Settings   *StudioSettings
	Initial    any
}

type studioBootstrap struct {
	Port        int            `json:"port"`
	Token       string         `json:"token"`
	BootID      string         `json:"bootId"`
	ProjectDir  string         `json:"projectDir"`
	ProjectName string         `json:"projectName"`
	Version     string         `json:"version"`
	Settings    StudioSettings `json:"settings"`
	Initial     any            `json:"initial,omitempty"`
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

	ext := strings.ToLower(path.Ext(rel))
	contentType, ok := mimeTypes[ext]
	if !ok {
		contentType = "application/octet-stream"
	}

	cacheControl := "no-store"
	if ext == ".woff2" || ext == ".woff" || ext == ".ttf" {
		cacheControl = "public, max-age=31536000, immutable"
	}

	return data, contentType, cacheControl, true
}

func projectBaseName(dir string) string {
	trimmed := strings.TrimRight(dir, "/\\")
	if trimmed == "" {
		return "workspace"
	}
	base := filepath.Base(trimmed)
	if base == "" || base == "/" || base == "\\" {
		return "workspace"
	}
	return base
}

const prePaintCriticalCSS = `html,body{margin:0;background:var(--background,oklch(0.982 calc(clamp(0,var(--theme-tint,0),100)/100*0.0108) var(--theme-hue,0)));color-scheme:light}` +
	`html[data-theme="absolutely"],html[data-theme="absolutely"] body{background:var(--background,oklch(0.978 0.003 106))}` +
	`html.dark,html.dark body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}` +
	`html.dark[data-theme="absolutely"],html.dark[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}` +
	`@media(prefers-color-scheme:dark){html:not(.light),html:not(.light) body{background:var(--background,oklch(0.158 calc(clamp(0,var(--theme-tint,0),100)/100*0.0204) var(--theme-hue,0)));color-scheme:dark}html:not(.light)[data-theme="absolutely"],html:not(.light)[data-theme="absolutely"] body{background:var(--background,oklch(0.258 0.0036 106))}}`

func colorSchemeMeta(mode string) string {
	switch mode {
	case "dark":
		return "dark"
	case "light":
		return "light"
	default:
		return "dark light"
	}
}

func safeThemeName(theme string) string {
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

func htmlThemeAttrs(s StudioSettings) string {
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
	settings := DefaultStudioSettings()
	if opts.Settings != nil {
		settings = *opts.Settings
	}

	version := opts.Version
	if version == "" {
		version = defaultStudioVersion
	}

	payload := studioBootstrap{
		Port:        opts.Port,
		Token:       opts.Token,
		BootID:      opts.BootID,
		ProjectDir:  opts.ProjectDir,
		ProjectName: projectBaseName(opts.ProjectDir),
		Version:     version,
		Settings:    settings,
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
    window.__BABASTUDIO__ = %s;
    (() => {
      const s = window.__BABASTUDIO__.settings || {};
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
`, htmlThemeAttrs(settings), colorSchemeMeta(settings.Mode), prePaintCriticalCSS, bootstrapJSON)
}
