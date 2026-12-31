// Checks that every Go package of the repository imports along the hexagonal rings of AGENTS.md.
package host

import (
	"bufio"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// The kinds of package the repository has. The first five are the rings of the table in AGENTS.md.
const (
	domain      = iota // host/internal/domain
	ports              // host/internal/ports
	application        // host/internal/app
	adapter            // host/internal/adapters/{inbound,outbound}/<name>
	composition        // host/cmd/<name>
	assets             // hud, skills: files embedded for a binary
	check              // host: this test
	unknown
)

// A place is where a package stands: its ring and, for an adapter, which one.
type place struct {
	kind    int
	adapter string
}

// placeOf reads the place of a package from its directory, given from the root of the repository.
func placeOf(dir string) place {
	parts := strings.Split(dir, "/")
	under := func(prefix string) bool { return dir == prefix || strings.HasPrefix(dir, prefix+"/") }
	switch {
	case under("host/internal/domain"):
		return place{kind: domain}
	case under("host/internal/ports"):
		return place{kind: ports}
	case under("host/internal/app"):
		return place{kind: application}
	case under("host/internal/adapters") && len(parts) >= 5 && (parts[3] == "inbound" || parts[3] == "outbound"):
		return place{kind: adapter, adapter: parts[3] + "/" + parts[4]}
	case under("host/cmd") && len(parts) >= 3:
		return place{kind: composition}
	case dir == "hud" || dir == "skills":
		return place{kind: assets}
	case dir == "host":
		return place{kind: check}
	}
	return place{kind: unknown}
}

// broken returns the rule that an import from one place to another breaks, or "" when the table allows it.
// Test files follow the rule of their package. A package may always import itself, as an external test does.
func broken(from, to place) string {
	switch from.kind {
	case domain:
		if to.kind != domain {
			return "ring 0 domain imports nothing of the repository"
		}
	case ports:
		if to.kind > ports {
			return "ring 1 ports may import ring 0 only"
		}
	case application:
		if to.kind > application {
			return "ring 2 application may import rings 0 and 1 only"
		}
	case adapter:
		switch {
		case to.kind <= ports, to.kind == adapter && to.adapter == from.adapter:
		case from.adapter == "inbound/cli" && (to.kind == application || to.adapter == "inbound/httpapi"):
			return "adapters/inbound/cli never imports app or adapters/inbound/httpapi"
		case to.kind == adapter:
			return "ring 3 adapters never import a peer adapter"
		case to.kind == application:
			return "ring 3 adapters may import rings 0 and 1 only, and reach app through a port"
		default:
			return "ring 3 adapters may import rings 0 and 1 only"
		}
	case composition:
	case assets:
		return "hud and skills only embed files and import nothing of the repository"
	case check:
		return "the ring check imports nothing of the repository"
	}
	return ""
}

// known lists the imports that break the table today, as "file -> package", each with what it is.
// A new one fails the test, and so does a line here that no import needs any more.
var known = map[string]string{
	"host/internal/adapters/inbound/cli/cli_test.go -> host/internal/adapters/inbound/httpapi":               "the CLI test talks to a real daemon over HTTP",
	"host/internal/adapters/inbound/cli/cli_test.go -> host/internal/app":                                    "the CLI test builds the engine behind that daemon",
	"host/internal/adapters/inbound/cli/cli_test.go -> host/internal/app/apptest":                            "the CLI test uses the stand-ins for the outbound ports",
	"host/internal/adapters/inbound/httpapi/server_test.go -> host/internal/app":                             "the HTTP test serves a real engine, not a fake inbound port",
	"host/internal/adapters/inbound/httpapi/server_test.go -> host/internal/app/apptest":                     "the HTTP test uses the stand-ins for the outbound ports",
	"host/internal/adapters/outbound/skilldist/skilldist_test.go -> host/internal/adapters/outbound/quickjs": "the skill test loads its built program in the real machine",
}

func TestRings(t *testing.T) {
	root, err := filepath.Abs("..")
	if err != nil {
		t.Fatal(err)
	}
	module := modulePath(t, filepath.Join(root, "go.mod"))

	var failures []string
	seen := map[string]bool{}
	err = filepath.WalkDir(root, func(file string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		name := entry.Name()
		if entry.IsDir() {
			if file != root && (strings.HasPrefix(name, ".") || name == "node_modules" || name == "dist") {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(name, ".go") {
			return nil
		}
		rel, err := filepath.Rel(root, file)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		from := placeOf(path.Dir(rel))
		if from.kind == unknown {
			failures = append(failures, rel+": its package stands in no ring of AGENTS.md")
			return nil
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), file, nil, parser.ImportsOnly)
		if err != nil {
			return err
		}
		for _, spec := range parsed.Imports {
			imported, err := strconv.Unquote(spec.Path.Value)
			if err != nil {
				return err
			}
			if imported != module && !strings.HasPrefix(imported, module+"/") {
				continue
			}
			target := strings.TrimPrefix(strings.TrimPrefix(imported, module), "/")
			rule := broken(from, placeOf(target))
			if rule == "" {
				continue
			}
			key := rel + " -> " + target
			if _, ok := known[key]; ok {
				seen[key] = true
				continue
			}
			failures = append(failures, rel+" imports "+target+": "+rule)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for key := range known {
		if !seen[key] {
			failures = append(failures, key+": listed as a known exception, but the import is gone; remove the line")
		}
	}
	sort.Strings(failures)
	for _, failure := range failures {
		t.Error(failure)
	}
}

func TestRingRules(t *testing.T) {
	cases := []struct {
		from, to string
		allowed  bool
	}{
		{"host/internal/domain", "host/internal/ports", false},
		{"host/internal/ports", "host/internal/domain", true},
		{"host/internal/ports", "host/internal/app", false},
		{"host/internal/app/player", "host/internal/ports", true},
		{"host/internal/app", "host/internal/app/apptest", true},
		{"host/internal/app", "host/internal/adapters/outbound/sqlite", false},
		{"host/internal/adapters/outbound/sqlite", "host/internal/domain", true},
		{"host/internal/adapters/outbound/sqlite", "host/internal/adapters/outbound/sqlite", true},
		{"host/internal/adapters/outbound/sqlite", "host/internal/adapters/outbound/quickjs", false},
		{"host/internal/adapters/inbound/httpapi", "host/internal/app", false},
		{"host/internal/adapters/inbound/cli", "host/internal/adapters/inbound/httpapi", false},
		{"host/internal/adapters/inbound/player", "hud", false},
		{"host/cmd/voss", "host/internal/adapters/inbound/player", true},
		{"host/cmd/voss", "hud", true},
		{"hud", "host/internal/domain", false},
	}
	for _, c := range cases {
		if rule := broken(placeOf(c.from), placeOf(c.to)); (rule == "") != c.allowed {
			t.Errorf("%s imports %s: allowed %v, but the rule says %q", c.from, c.to, c.allowed, rule)
		}
	}
	if placeOf("host/internal/other").kind != unknown {
		t.Error("host/internal/other stands in no ring")
	}
}

// modulePath reads the module path of the repository from its go.mod.
func modulePath(t *testing.T, file string) string {
	t.Helper()
	opened, err := os.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	defer opened.Close()
	lines := bufio.NewScanner(opened)
	for lines.Scan() {
		if name, ok := strings.CutPrefix(strings.TrimSpace(lines.Text()), "module "); ok {
			return strings.TrimSpace(name)
		}
	}
	t.Fatalf("%s names no module", file)
	return ""
}
