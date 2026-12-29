// A compiled baba stays small, shares one React, reads only its project and shows its own mistakes.
package local

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

func TestCompilesOnOpen(t *testing.T) {
	root := t.TempDir()
	write := func(file, text string) {
		t.Helper()
		file = filepath.Join(root, file)
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	const folder = "project/skills/film/babas/shot-list/"
	write(folder+"main.tsx", `
import { Star } from "lucide-react"
import { mount } from "voss"
import old from "old"
import { label } from "../../label.ts"
import source from "./other.tsx?raw"
import "./look.css"
const closing: string = "</script><!--"
mount(<Star aria-label={label + closing + source + old} />)`)
	write(folder+"look.css", ".star { color: red }")
	write(folder+"other.tsx", "const raw = <b>text</b>")
	write(folder+"node_modules/old/index.js", `module.exports = require("react").version`)
	write("project/skills/film/label.ts", `export const label: string = "shared"`)
	write("secret.ts", `export const secret = "outside"`)
	write("secret.txt", "outside")

	apps, err := Discover(filepath.Join(root, "project"), filepath.Join(root, "data"))
	if err != nil {
		t.Fatal(err)
	}
	err = apps.IncludeFramework(fstest.MapFS{
		"framework.json": {Data: []byte(`{"style":"/style.css","imports":{"voss":"/voss.js","react":"/react.js","react/jsx-runtime":"/jsx.js"}}`)},
		"icons.js":       {Data: []byte(`import{createElement}from"react";var make=(n)=>()=>createElement(n);var Star=/* @__PURE__ */make("star-icon"),Moon=/* @__PURE__ */make("moon-icon");export{Star,Moon}`)},
	})
	if err != nil {
		t.Fatal(err)
	}
	const id = "project/film/shot-list"
	if title := apps.List()[0].Title; title != "Shot list" {
		t.Fatal(title)
	}
	open := func() string {
		t.Helper()
		page, err := apps.Asset(id, "index.html")
		if err != nil {
			t.Fatal(err)
		}
		return string(page)
	}
	page := open()
	for _, want := range []string{
		"<title>Shot list</title>", `href="/style.css"`, `"voss":"/voss.js"`, "color: red", "star-icon", "shared",
		"const raw = <b>text</b>", `from "react"`,
	} {
		if !strings.Contains(page, want) {
			t.Errorf("missing %s", want)
		}
	}
	if strings.Contains(page, "moon-icon") || strings.Contains(page, "<!--") {
		t.Error("the page holds an unused icon or an open comment")
	}
	if n := strings.Count(page, "</script>"); n != 5 {
		t.Errorf("the code closes its own script: %d", n)
	}
	// The next opening reads the files again, and a mistake is what it shows.
	for source, want := range map[string]string{
		"const broken = <b>":                                                  "main.tsx:1:",
		`import x from "missing"; x()`:                                        "missing",
		`import x from "react-dom/server"; x()`:                               "Voss has no",
		`import { secret } from "../../../../../secret"; console.log(secret)`: "outside the project",
		`import s from "../../../../../secret.txt?raw"; console.log(s)`:       "outside the project",
	} {
		write(folder+"main.tsx", source)
		if page := open(); !strings.Contains(page, `failed("`) || !strings.Contains(page, want) {
			t.Errorf("%s: %s", source, page[strings.LastIndex(page, "<script"):])
		}
	}
	for _, name := range []string{"main.tsx", "look.css", "assets/main.tsx"} {
		if _, err := apps.Asset(id, name); err == nil {
			t.Errorf("served %s", name)
		}
	}
	// A page of its own needs nothing from the framework.
	write(folder+"index.html", "mine")
	if page := open(); page != "mine" {
		t.Fatal(page)
	}
}
