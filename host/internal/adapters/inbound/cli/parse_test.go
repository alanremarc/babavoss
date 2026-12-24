// Tests of how arguments become steps and payloads.
package cli

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

func TestCoerce(t *testing.T) {
	for raw, want := range map[string]string{
		"true": `true`, "false": `false`, "null": `null`, "12": `12`, "-1.5": `-1.5`, `{"a":1}`: `{"a":1}`, "[1,2]": `[1,2]`, `"5"`: `"5"`,
		"": `""`, "pear": `"pear"`, "True": `"True"`, "007": `"007"`, "1.": `"1."`, "+1": `"+1"`, " 1": `" 1"`, "a=b": `"a=b"`, "{oops": `"{oops"`,
		"9007199254740992": `9007199254740992`, "12345678901234567890": `"12345678901234567890"`, "NaN": `"NaN"`,
	} {
		got, err := json.Marshal(coerce(raw))
		if err != nil || string(got) != want {
			t.Errorf("%q: got %s, want %s", raw, got, want)
		}
	}
}

func TestSplitWords(t *testing.T) {
	for line, want := range map[string][]string{
		`kizi  add text=a`:         {"kizi", "add", "text=a"},
		`add text="a b" x='c "d"'`: {"add", "text=a b", `x=c "d"`},
		`add a\ b "c\"d" "e\n" ''`: {"add", "a b", `c"d`, `e\n`, ""},
		`--data '{"a": 1}'`:        {"--data", `{"a": 1}`},
		"":                         nil,
	} {
		got, err := splitWords(line)
		if err != nil || !slices.Equal(got, want) {
			t.Errorf("%s: got %q, %v", line, got, err)
		}
	}
}

func TestParseStep(t *testing.T) {
	step, err := parseStep([]string{"/log", "add", "n=1", "s=x", "deep=[1]"}, "", false, nil)
	if err != nil || step.Route != "/log" || step.Action != "add" {
		t.Fatalf("got %+v, %v", step, err)
	}
	if got, _ := json.Marshal(step.Payload); string(got) != `{"deep":[1],"n":1,"s":"x"}` {
		t.Fatalf("got %s", got)
	}
	step, err = parseStep([]string{"add"}, "-", true, strings.NewReader(`["piped"]`))
	if got, _ := json.Marshal(step.Payload); err != nil || string(got) != `["piped"]` {
		t.Fatalf("got %s, %v", got, err)
	}
	if step, err := parseStep([]string{"add"}, "", false, nil); err != nil || step.Payload != nil {
		t.Fatalf("got %+v, %v", step, err)
	}
}

func TestParseTakesFlagsAnywhere(t *testing.T) {
	in, err := parse([]string{"--json", "kizi", "--gen=3", "add", "--", "--not-a-flag"})
	if err != nil || !in.has("json") || in.flag("gen") != "3" || !slices.Equal(in.args, []string{"kizi", "add", "--not-a-flag"}) {
		t.Fatalf("got %+v, %v", in, err)
	}
}
