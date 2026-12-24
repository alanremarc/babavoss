// Tests that the embedded types and the wire JSON keep to the contract.
package ports

import (
	"encoding/json"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func TestTypesDTS(t *testing.T) {
	if !strings.HasPrefix(TypesDTS, "// ") {
		t.Error("the file must open with its role")
	}
	if strings.Contains(TypesDTS, ";") || strings.Contains(TypesDTS, ": any") {
		t.Error("the types use no semicolons and no any")
	}
	for _, name := range []string{"__babavossProgram?", "__babavossHost?", "__babavossScreen?"} {
		if !strings.Contains(TypesDTS, name) {
			t.Errorf("window.%s is missing", name)
		}
	}
	line := regexp.MustCompile(`(?m)^type HostCallName = (.+)$`).FindStringSubmatch(TypesDTS)
	if line == nil {
		t.Fatal("HostCallName is missing")
	}
	var names []domain.HostCallName
	for _, name := range strings.Split(line[1], " | ") {
		names = append(names, domain.HostCallName(strings.Trim(name, `"`)))
	}
	if !slices.Equal(names, domain.HostCallNames) {
		t.Errorf("the types list %q, the domain %q", names, domain.HostCallNames)
	}
}

// The interfaces in babavoss.d.ts and the Go structs that carry them must have the same fields.
func TestTypesDTSMatchGo(t *testing.T) {
	field := regexp.MustCompile(`(?m)^  (?:readonly )?(\w+)\??:`)
	for name, value := range map[string]any{
		"DeclaredPaths": domain.DeclaredPaths{}, "HostCallDecl": domain.HostCallDecl{}, "BabavossAbout": domain.ProgramAbout{},
		"BabavossFound": domain.BootFound{}, "ActionParam": domain.ActionParam{}, "ActionSpec": domain.ActionSpec{},
		"TextPart": domain.TextPart{}, "SessionView": domain.SessionView{}, "FsReadResult": domain.FsReadResult{},
		"FsWriteResult": domain.FsWriteResult{}, "FsWatchResult": domain.FsWatchResult{}, "FsWatchEvent": domain.FsWatchEvent{},
		"ExecResult": domain.ExecResult{}, "NetResult": domain.NetResult{},
		"FsReadParams": domain.FsReadParams{}, "FsWriteParams": domain.FsWriteParams{}, "FsWatchParams": domain.FsWatchParams{},
		"ExecParams": domain.ExecParams{}, "NetParams": domain.NetParams{},
	} {
		block := regexp.MustCompile(`(?ms)^interface ` + name + `( extends HostCallLabel)? \{\n(.*?)^\}`).FindStringSubmatch(TypesDTS)
		if block == nil {
			t.Errorf("%s is missing", name)
			continue
		}
		var declared []string
		if block[1] != "" {
			declared = append(declared, "label")
		}
		for _, match := range field.FindAllStringSubmatch(block[2], -1) {
			declared = append(declared, match[1])
		}
		var tagged []string
		for structField := range reflect.TypeOf(value).Fields() {
			tag, _, _ := strings.Cut(structField.Tag.Get("json"), ",")
			tagged = append(tagged, tag)
		}
		slices.Sort(declared)
		slices.Sort(tagged)
		if !slices.Equal(declared, tagged) {
			t.Errorf("%s: the types have %q, Go has %q", name, declared, tagged)
		}
	}
}

func TestWireKeepsWhatWasSent(t *testing.T) {
	for name, c := range map[string]struct {
		into any
		raw  string
	}{
		"gen 0 is not no gen": {&ActRequest{}, `{"action":"add","payload":false,"ifGen":0}`},
		"no gen":              {&ActRequest{}, `{"steps":[{"action":"add","payload":{"n":1},"route":"/a"}],"actor":"agent"}`},
		"undo to gen 0":       {&UndoSessionRequest{}, `{"gen":0}`},
		"undo the last":       {&UndoSessionRequest{}, `{}`},
		"view":                {&ViewResponse{}, `{"session":{"sessionId":"s","name":"kizi","title":"","skill":"canvas","schema":"canvas/1","hash":"h","status":"idle","viewers":0,"gen":0,"route":"/","url":"u","screenUrl":"v","canUndo":false,"createdAt":"2026-12-24T00:00:00Z","updatedAt":"2026-12-24T00:00:00Z"},"gen":0,"full":true,"view":{"route":"/","title":"","facts":{},"actions":[]},"text":""}`},
		"global event":        {&SSEGlobalEvent{}, `{"type":"skills_changed","skill":"canvas"}`},
	} {
		if err := json.Unmarshal([]byte(c.raw), c.into); err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if got, err := json.Marshal(c.into); err != nil || string(got) != c.raw {
			t.Errorf("%s: %v\ngot  %s\nwant %s", name, err, got, c.raw)
		}
	}
}
