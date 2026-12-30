// A baba written as main.tsx compiles when it opens. The framework comes from Voss, its other packages from its folder.
package local

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"path"
	"path/filepath"
	"strings"

	"github.com/evanw/esbuild/pkg/api"
)

// Framework is the browser code every compiled baba shares, by the names it is imported with.
type Framework struct {
	Imports map[string]string `json:"imports"`
	Style   string            `json:"style"`
	icons   string
}

func (a *Apps) IncludeFramework(files fs.FS) error {
	data, err := fs.ReadFile(files, "framework.json")
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, &a.framework); err != nil {
		return err
	}
	icons, err := fs.ReadFile(files, "icons.js")
	a.framework.icons = string(icons)
	return err
}

// One response holds the whole baba, so its code and its styles always come from the same reading.
const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="color-scheme" content="light dark">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>%s</title>
<link rel="stylesheet" href="%s">
<style>%s</style>
<script src="/_/sdk.js"></script>
<script>voss.skill = %s</script>
<script type="importmap">%s</script>
<script>
function failed(message) {
  const root = document.getElementById("root")
  if (root.firstChild) return
  const text = document.createElement("pre")
  text.setAttribute("role", "alert")
  text.style.cssText = "margin:0;padding:16px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text"
  text.textContent = message
  root.append(text)
}
addEventListener("error", (e) => failed(e.message))
addEventListener("unhandledrejection", (e) => failed(String(e.reason)))
</script>
</head>
<body><div id="root"></div>
<script type="module">%s</script>
</body>
</html>
`

func (a *Apps) compile(app installation) ([]byte, error) {
	names, err := json.Marshal(map[string]any{"imports": a.framework.Imports})
	if err != nil {
		return nil, err
	}
	// The document calls the tools of its package in the version it was written against, and says what they lead to.
	skill, err := json.Marshal(map[string]any{"name": strings.Split(app.ID, "/")[1], "version": app.ToolVersion, "consequences": app.Consequences})
	if err != nil {
		return nil, err
	}
	code, style, err := bundle(app.dir, app.root, a.framework)
	if err != nil {
		message, e := json.Marshal(err.Error())
		if e != nil {
			return nil, e
		}
		code, style = "failed("+string(message)+")", ""
	}
	return fmt.Appendf(nil, page, html.EscapeString(app.Title), a.framework.Style, style, skill, names, code), nil
}

func bundle(dir, root string, shared Framework) (code, style string, err error) {
	if root, err = filepath.EvalSymlinks(root); err != nil {
		return "", "", err
	}
	if dir, err = filepath.EvalSymlinks(dir); err != nil {
		return "", "", err
	}
	result := api.Build(api.BuildOptions{
		AbsWorkingDir: dir,
		EntryPoints:   []string{"main.tsx"},
		Outdir:        dir,
		Bundle:        true,
		Format:        api.FormatESModule,
		Platform:      api.PlatformBrowser,
		Target:        api.ESNext,
		JSX:           api.JSXAutomatic,
		TsconfigRaw:   "{}",
		Define:        map[string]string{"process.env.NODE_ENV": `"production"`},
		Loader: map[string]api.Loader{
			".svg": api.LoaderDataURL, ".png": api.LoaderDataURL, ".jpg": api.LoaderDataURL, ".webp": api.LoaderDataURL,
		},
		Plugins: []api.Plugin{framework(shared), within(root)},
	})
	if len(result.Errors) > 0 {
		text := api.FormatMessages(result.Errors, api.FormatMessagesOptions{Kind: api.ErrorMessage})
		return "", "", errors.New(strings.TrimSpace(strings.Join(text, "")))
	}
	for _, file := range result.OutputFiles {
		if path.Ext(file.Path) == ".css" {
			style = string(file.Contents)
		} else {
			// The parser of an inline script gives this one sequence a meaning of its own.
			code = strings.ReplaceAll(string(file.Contents), "<!--", `\x3C!--`)
		}
	}
	return code, style, nil
}

// framework leaves the shared modules to the browser and takes single icons out of their file. A package that requires React the old way gets the same one.
func framework(shared Framework) api.Plugin {
	return api.Plugin{Name: "framework", Setup: func(b api.PluginBuild) {
		b.OnResolve(api.OnResolveOptions{Filter: `^(voss|lucide-react|react|react-dom)(/.*)?$`}, func(args api.OnResolveArgs) (api.OnResolveResult, error) {
			if args.Path == "lucide-react" {
				return api.OnResolveResult{Path: args.Path, Namespace: "icons", SideEffects: api.SideEffectsFalse}, nil
			}
			if shared.Imports[args.Path] == "" {
				return api.OnResolveResult{}, fmt.Errorf("Voss has no %q", args.Path)
			}
			// The browser reports a name that an imported module does not have. A required one needs a module around it.
			if args.Kind != api.ResolveJSRequireCall {
				return api.OnResolveResult{Path: args.Path, External: true}, nil
			}
			return api.OnResolveResult{Path: args.Path, Namespace: "voss"}, nil
		})
		b.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "icons"}, func(api.OnLoadArgs) (api.OnLoadResult, error) {
			return api.OnLoadResult{Contents: &shared.icons}, nil
		})
		b.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "voss"}, func(args api.OnLoadArgs) (api.OnLoadResult, error) {
			from, _ := json.Marshal(args.Path)
			code := "export * from " + string(from)
			if strings.HasPrefix(args.Path, "react") && !strings.Contains(args.Path, "jsx") {
				code += "\nexport { default } from " + string(from)
			}
			return api.OnLoadResult{Contents: &code}, nil
		})
	}}
}

// within keeps the compiler inside the project. The import "./file.tsx?raw" gives the text of a file.
func within(root string) api.Plugin {
	return api.Plugin{Name: "project", Setup: func(b api.PluginBuild) {
		check := func(file string) error {
			real, err := filepath.EvalSymlinks(file)
			if err != nil {
				return err
			}
			inside, err := filepath.Rel(root, real)
			if err != nil || !filepath.IsLocal(inside) {
				return fmt.Errorf("%s is outside the project", filepath.Base(file))
			}
			return nil
		}
		b.OnResolve(api.OnResolveOptions{Filter: `^\..*\?raw$`}, func(args api.OnResolveArgs) (api.OnResolveResult, error) {
			file := filepath.Join(args.ResolveDir, filepath.FromSlash(strings.TrimSuffix(args.Path, "?raw")))
			return api.OnResolveResult{Path: file, Namespace: "raw"}, nil
		})
		b.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "raw"}, func(args api.OnLoadArgs) (api.OnLoadResult, error) {
			if err := check(args.Path); err != nil {
				return api.OnLoadResult{}, err
			}
			data, err := readRoot(filepath.Dir(args.Path), filepath.Base(args.Path))
			if err != nil {
				return api.OnLoadResult{}, err
			}
			text := string(data)
			return api.OnLoadResult{Contents: &text, Loader: api.LoaderText}, nil
		})
		b.OnLoad(api.OnLoadOptions{Filter: `.*`, Namespace: "file"}, func(args api.OnLoadArgs) (api.OnLoadResult, error) {
			return api.OnLoadResult{}, check(args.Path)
		})
	}}
}
