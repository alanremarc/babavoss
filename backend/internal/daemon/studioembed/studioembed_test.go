// Unit tests for embedded Studio asset serving and zero-flash HTML rendering.
package studioembed

import (
	"encoding/json"
	"io/fs"
	"strings"
	"testing"
)

func TestServeAssetEmbeddedFiles(t *testing.T) {
	mainBytes, ct, cc, ok := ServeAsset("main.js")
	if !ok {
		t.Fatal("expected main.js to be served")
	}
	if len(mainBytes) == 0 {
		t.Fatal("expected non-empty main.js")
	}
	if ct != "text/javascript; charset=utf-8" {
		t.Fatalf("unexpected content-type for main.js: %q", ct)
	}
	if cc != "no-store" {
		t.Fatalf("unexpected cache-control for main.js: %q", cc)
	}

	cssBytes, ct, cc, ok := ServeAsset("styles.css")
	if !ok {
		t.Fatal("expected styles.css to be served")
	}
	if len(cssBytes) == 0 {
		t.Fatal("expected non-empty styles.css")
	}
	if ct != "text/css; charset=utf-8" {
		t.Fatalf("unexpected content-type for styles.css: %q", ct)
	}
	if cc != "no-store" {
		t.Fatalf("unexpected cache-control for styles.css: %q", cc)
	}

	entries, err := fs.ReadDir(Assets, "assets")
	if err != nil {
		t.Fatalf("failed reading embedded assets dir: %v", err)
	}

	foundFont := false
	for _, entry := range entries {
		if strings.HasSuffix(entry.Name(), ".woff2") {
			foundFont = true
			fontBytes, fontCT, fontCC, fontOK := ServeAsset(entry.Name())
			if !fontOK || len(fontBytes) == 0 {
				t.Fatalf("expected embedded font %q to be served", entry.Name())
			}
			if fontCT != "font/woff2" {
				t.Fatalf("expected font/woff2, got %q", fontCT)
			}
			if fontCC != "public, max-age=31536000, immutable" {
				t.Fatalf("expected immutable cache-control for font, got %q", fontCC)
			}
			break
		}
	}
	if !foundFont {
		t.Fatal("expected at least one embedded .woff2 asset")
	}
}

func TestServeAssetRejectsTraversalAndMissing(t *testing.T) {
	badPaths := []string{
		"",
		"..",
		"../studioembed.go",
		"assets/main.js",
		"/main.js",
		"sub/main.js",
		`..\main.js`,
		"main.js\x00.txt",
		"does-not-exist.js",
	}

	for _, rel := range badPaths {
		data, ct, cc, ok := ServeAsset(rel)
		if ok || data != nil || ct != "" || cc != "" {
			t.Errorf("expected ServeAsset(%q) to fail, got ok=%v ct=%q cc=%q", rel, ok, ct, cc)
		}
	}
}

func TestRenderStudioHTMLDefaultsAndScriptSafety(t *testing.T) {
	html := RenderStudioHTML(RenderOptions{
		Port:       7777,
		Token:      "tok-</script><img onerror=alert(1)>",
		BootID:     "boot-123",
		ProjectDir: "/home/alice/Work/babavoss",
	})

	if !strings.HasPrefix(html, "<!doctype html>\n") {
		t.Fatal("expected HTML5 doctype")
	}
	if !strings.Contains(html, `<link rel="stylesheet" href="/__studio/styles.css" />`) {
		t.Fatal("expected /__studio/styles.css link")
	}
	if !strings.Contains(html, `<script type="module" src="/__studio/main.js"></script>`) {
		t.Fatal("expected /__studio/main.js module script")
	}
	if strings.Contains(html, `class="dark"`) || strings.Contains(html, `class="light"`) {
		t.Fatal("expected system mode to omit class=dark/light on <html>")
	}
	metaIdx := strings.Index(html, `<meta name="color-scheme" content="dark light" />`)
	styleIdx := strings.Index(html, `background:var(--background,`)
	bootIdx := strings.Index(html, `window.__BABASTUDIO__ = `)
	cssIdx := strings.Index(html, `<link rel="stylesheet" href="/__studio/styles.css" />`)
	if metaIdx < 0 || styleIdx < 0 || !(metaIdx < styleIdx && styleIdx < bootIdx && bootIdx < cssIdx) {
		t.Fatalf("expected color-scheme meta and var(--background,...) pre-paint style before bootstrap JSON and styles.css (meta=%d style=%d boot=%d css=%d)", metaIdx, styleIdx, bootIdx, cssIdx)
	}
	if !strings.Contains(html, `--theme-hue`) || !strings.Contains(html, `--theme-tint`) || !strings.Contains(html, `--theme-vivid`) {
		t.Fatal("expected zero-flash OKLCH theme pre-paint script")
	}

	// Ensure unescaped closing script tag never appears inside bootstrap JSON.
	if strings.Contains(html, `tok-</script>`) {
		t.Fatal("expected '<' to be escaped in window.__BABASTUDIO__ JSON")
	}
	if !strings.Contains(html, `tok-\u003c/script\u003e`) {
		t.Fatalf("expected \\u003c escaping for script tag in bootstrap JSON")
	}

	// Extract and parse bootstrap JSON.
	const marker = "window.__BABASTUDIO__ = "
	idx := strings.Index(html, marker)
	if idx < 0 {
		t.Fatal("missing window.__BABASTUDIO__ assignment")
	}
	rest := html[idx+len(marker):]
	end := strings.Index(rest, ";\n")
	if end < 0 {
		t.Fatal("missing bootstrap JSON terminator")
	}

	var parsed map[string]any
	if err := json.Unmarshal([]byte(rest[:end]), &parsed); err != nil {
		t.Fatalf("bootstrap JSON failed to unmarshal: %v", err)
	}
	if parsed["port"] != float64(7777) {
		t.Fatalf("unexpected port: %v", parsed["port"])
	}
	if parsed["token"] != "tok-</script><img onerror=alert(1)>" {
		t.Fatalf("unexpected token: %v", parsed["token"])
	}
	if parsed["bootId"] != "boot-123" {
		t.Fatalf("unexpected bootId: %v", parsed["bootId"])
	}
	if parsed["projectDir"] != "/home/alice/Work/babavoss" {
		t.Fatalf("unexpected projectDir: %v", parsed["projectDir"])
	}
	if parsed["projectName"] != "babavoss" {
		t.Fatalf("unexpected projectName: %v", parsed["projectName"])
	}
	if parsed["version"] != "0.92.0" {
		t.Fatalf("unexpected default version: %v", parsed["version"])
	}

	settings, ok := parsed["settings"].(map[string]any)
	if !ok {
		t.Fatalf("expected settings object, got %T", parsed["settings"])
	}
	if settings["schemaVersion"] != float64(1) || settings["mode"] != "system" || settings["theme"] != "neutral" || settings["side"] != "left" || settings["motion"] != "full" || settings["scale"] != float64(1) {
		t.Fatalf("unexpected default settings: %#v", settings)
	}
}

func TestRenderStudioHTMLCustomSettingsAndWorkspaceFallback(t *testing.T) {
	custom := StudioSettings{
		SchemaVersion: 1,
		Mode:          "dark",
		Theme:         "ocean",
		Hue:           210,
		Tint:          0.4,
		Vivid:         0.6,
		Side:          "right",
		Motion:        "reduced",
		Scale:         1.1,
	}

	html := RenderStudioHTML(RenderOptions{
		Port:       8888,
		Token:      "secret",
		ProjectDir: "/",
		Version:    "1.0.0",
		Settings:   &custom,
	})

	if !strings.Contains(html, `"projectName":"workspace"`) {
		t.Fatalf("expected root projectDir to fall back to projectName workspace")
	}
	if !strings.Contains(html, `"version":"1.0.0"`) {
		t.Fatalf("expected custom version 1.0.0")
	}
	if !strings.Contains(html, `"theme":"ocean"`) || !strings.Contains(html, `"mode":"dark"`) || !strings.Contains(html, `"side":"right"`) {
		t.Fatalf("expected custom settings in rendered HTML")
	}
	if !strings.Contains(html, `<html lang="en" class="dark" data-theme="ocean"`) {
		t.Fatalf("expected SSR dark class and ocean data-theme on <html>")
	}
	if !strings.Contains(html, `<meta name="color-scheme" content="dark" />`) {
		t.Fatalf("expected explicit dark color-scheme meta tag")
	}
}
