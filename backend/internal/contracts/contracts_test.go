// Tests for the JSON form of contract types.
package contracts

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestHostCallNamesAndErrorShape(t *testing.T) {
	want := []HostCallName{
		"host.fs.read", "host.fs.write", "host.fs.watch", "host.exec", "host.net",
		"host.blueprint.read", "host.blueprint.write", "host.blueprint.watch",
	}
	got := []HostCallName{
		CallFsRead, CallFsWrite, CallFsWatch, CallExec, CallNet,
		CallBlueprintRead, CallBlueprintWrite, CallBlueprintWatch,
	}
	if !slices.Equal(got, want) {
		t.Fatalf("host calls = %v, want %v", got, want)
	}

	errShape := HostErrorShape{Code: E_NOT_FOUND, Message: "missing baba"}
	if errShape.Error() != "E_NOT_FOUND: missing baba" {
		t.Fatalf("unexpected Error(): %q", errShape.Error())
	}
}

func TestFactChangeJSONNullParity(t *testing.T) {
	addedNull := FactChange{Key: "x", Kind: FactAdded, After: nil}
	b, err := json.Marshal(addedNull)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if _, hasAfter := m["after"]; !hasAfter {
		t.Fatalf("expected explicit after:null in %s", string(b))
	}
	if _, hasBefore := m["before"]; hasBefore {
		t.Fatalf("did not expect before on added fact: %s", string(b))
	}

	changed := FactChange{Key: "y", Kind: FactChanged, Before: 0, After: false}
	b, err = json.Marshal(changed)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	m = nil
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if m["before"] != float64(0) || m["after"] != false {
		t.Fatalf("unexpected changed JSON: %s", string(b))
	}
}

func TestViewReadResultJSONZeroFromGen(t *testing.T) {
	zero := 0
	res := ViewReadResult{
		Kind:    ViewReadKindDiff,
		FromGen: &zero,
		Gen:     1,
		Diff: &ViewDiff{
			Route:   "/",
			Facts:   []FactChange{},
			Actions: ActionDiff{Added: []ActionDescriptor{}, Removed: []string{}, Changed: []ActionDescriptor{}},
			Links:   LinkDiff{Added: []string{}, Removed: []string{}},
			Empty:   false,
		},
	}
	b, err := json.Marshal(res)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if v, ok := m["fromGen"]; !ok || v != float64(0) {
		t.Fatalf("expected fromGen:0 in %s", string(b))
	}
	if _, hasView := m["view"]; hasView {
		t.Fatalf("did not expect view field in diff result: %s", string(b))
	}
}

func TestAuditEventJSONKindParity(t *testing.T) {
	viewEv := AuditEvent{
		TS:        "2026-12-17T20:00:00Z",
		BabaID:    "p-1",
		Skill:     "board",
		Actor:     AuditActorAgent,
		Kind:      AuditKindView,
		Route:     "/",
		Gen:       0,
		ViewBytes: 0,
		DiffBytes: 0,
		LatencyMs: 0,
	}
	b, err := json.Marshal(viewEv)
	if err != nil {
		t.Fatalf("marshal view event failed: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	for _, required := range []string{"ts", "babaId", "skill", "actor", "kind", "route", "gen", "viewBytes", "diffBytes", "latencyMs"} {
		if _, ok := m[required]; !ok {
			t.Fatalf("missing required field %q in %s", required, string(b))
		}
	}
	if _, hasQuiet := m["quiet"]; hasQuiet {
		t.Fatalf("unexpected quiet field on view event: %s", string(b))
	}

	actEv := AuditEvent{
		TS:        "2026-12-17T20:00:01Z",
		BabaID:    "p-1",
		Skill:     "board",
		Actor:     AuditActorAgent,
		Kind:      AuditKindAct,
		Action:    "move",
		GenBefore: 0,
		GenAfter:  0,
		Status:    422,
		Quiet:     false,
		Reason:    "unknown card",
		LatencyMs: 12,
	}
	b, err = json.Marshal(actEv)
	if err != nil {
		t.Fatalf("marshal act event failed: %v", err)
	}
	var roundTrip AuditEvent
	if err := json.Unmarshal(b, &roundTrip); err != nil {
		t.Fatalf("unmarshal act event failed: %v", err)
	}
	if roundTrip.Kind != AuditKindAct || roundTrip.Status != 422 || roundTrip.Reason != "unknown card" {
		t.Fatalf("round-trip mismatch: %+v", roundTrip)
	}
}

func TestFramesCarryExactlyTheirOwnFields(t *testing.T) {
	cause := &CallCause{ID: "v-1", Actor: AuditActorAgent, Route: "/"}
	for want, frame := range map[string]any{
		`{"type":"view","id":"v-1","route":"/","cause":{"id":"v-1","actor":"agent","route":"/"}}`: VossToVM{Type: "view", ID: "v-1", Route: "/", Cause: cause},
		`{"type":"load","id":"l-1","state":null}`:                                                 VossToVM{Type: "load", ID: "l-1"},
		`{"type":"birth","id":"b-1","input":{"seed":"s","taken":null}}`:                           VossToVM{Type: "birth", ID: "b-1", Input: BirthInput{Seed: "s"}},
		`{"type":"screen","gen":0}`:                                                               VossToScreen{Type: "screen"},
		`{"type":"reload"}`:                                                                       VossToScreen{Type: "reload", Gen: 4},
		`{"type":"act_result","id":"a","gen":2,"result":{"ok":true}}`:                             VossToScreen{Type: "act_result", ID: "a", Gen: 2, Result: &ActResult{OK: true}},
		`{"type":"call","id":"c-1","method":"host.exec","params":{}}`:                             VMToVoss{Type: "call", ID: "c-1", Method: CallExec, Params: map[string]any{}},
	} {
		got, err := json.Marshal(frame)
		if err != nil || string(got) != want {
			t.Errorf("frame = %s (%v), want %s", got, err, want)
		}
	}
}

func TestApiActResponseAndBabaInfoJSONParity(t *testing.T) {
	conflict := ApiActResponse{
		OK:          false,
		Status:      409,
		BabaID:      "p-1",
		Skill:       "notes",
		ExpectedGen: 0,
		CurrentGen:  2,
		Notices:     nil,
	}
	b, err := json.Marshal(conflict)
	if err != nil {
		t.Fatalf("marshal conflict failed: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if m["expectedGen"] != float64(0) || m["currentGen"] != float64(2) {
		t.Fatalf("expected expectedGen:0 currentGen:2 in %s", string(b))
	}
	if _, hasGen := m["gen"]; hasGen {
		t.Fatalf("did not expect gen on 409 conflict: %s", string(b))
	}
	notices, ok := m["notices"].([]any)
	if !ok || len(notices) != 0 {
		t.Fatalf("expected non-null empty notices array in %s", string(b))
	}

	info := BabaInfo{
		BabaID:    "p-1",
		Skill:     "notes",
		HomeDir:   "/work",
		Status:    BabaAsleep,
		VMID:      nil,
		ScreenIDs: []string{},
		Gen:       0,
		Route:     "/",
		CreatedAt: "2026-12-17T20:00:00Z",
		UpdatedAt: "2026-12-17T20:00:00Z",
	}
	b, err = json.Marshal(info)
	if err != nil {
		t.Fatalf("marshal BabaInfo failed: %v", err)
	}
	m = nil
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal BabaInfo failed: %v", err)
	}
	v, hasVM := m["vmId"]
	if !hasVM || v != nil {
		t.Fatalf("expected vmId:null in %s", string(b))
	}
}

func TestAuditEventBytes(t *testing.T) {
	yes, exit := true, 0
	base := AuditEvent{TS: "t", BabaID: "b", Skill: "s", Actor: AuditActorAgent}
	full := AuditEvent{
		TS: "t", BabaID: "b", Skill: "s", Actor: AuditActorAgent, HomeDir: "/h", Scope: "home", BundleSha256: "x",
		Route: "/r", Gen: 1, ViewBytes: 2, DiffBytes: 3, MaxFactBytes: 4, MaxFactDepth: 5, FactsHash: "f", UndocumentedActions: 6, FullRead: true,
		Action: "a", GenBefore: 7, GenAfter: 8, Status: 200, Quiet: true, Offered: &yes, ActionHasParams: &yes, EmptySummary: true, EmptyDiff: true,
		Call: CallExec, Label: "l", CallKind: CallKindRun, Target: "g", Outcome: CallOK, Code: E_OFF, ExitCode: &exit, HTTPStatus: 9, ResultBytes: 10, WaitMs: 11,
		From: BabaAsleep, To: BabaAwake, Reason: "why", LatencyMs: 12,
	}
	const head = `{"ts":"t","babaId":"b","skill":"s","actor":"agent",`
	const fullHead = head + `"homeDir":"/h","scope":"home","bundleSha256":"x",`
	for _, c := range []struct {
		kind         AuditEventKind
		empty, whole string
	}{
		{AuditKindView,
			head + `"kind":"view","route":"","gen":0,"viewBytes":0,"diffBytes":0,"latencyMs":0}`,
			fullHead + `"kind":"view","route":"/r","gen":1,"viewBytes":2,"diffBytes":3,"maxFactBytes":4,"maxFactDepth":5,"factsHash":"f","undocumentedActions":6,"fullRead":true,"latencyMs":12}`},
		{AuditKindAct,
			head + `"kind":"act","action":"","genBefore":0,"genAfter":0,"status":0,"quiet":false,"latencyMs":0}`,
			fullHead + `"kind":"act","action":"a","route":"/r","genBefore":7,"genAfter":8,"status":200,"quiet":true,"offered":true,"actionHasParams":true,"emptySummary":true,"emptyDiff":true,"viewBytes":2,"diffBytes":3,"reason":"why","latencyMs":12}`},
		{AuditKindCall,
			head + `"kind":"call","call":"","target":"","outcome":"","resultBytes":0,"latencyMs":0}`,
			fullHead + `"kind":"call","call":"host.exec","label":"l","callKind":"run","target":"g","action":"a","route":"/r","outcome":"ok","code":"E_OFF","exitCode":0,"httpStatus":9,"resultBytes":10,"reason":"why","waitMs":11,"latencyMs":12}`},
		{AuditKindBaba,
			head + `"kind":"baba","from":"","to":"","reason":""}`,
			fullHead + `"kind":"baba","from":"asleep","to":"awake","reason":"why"}`},
	} {
		base.Kind, full.Kind = c.kind, c.kind
		for want, event := range map[string]AuditEvent{c.empty: base, c.whole: full} {
			got, err := json.Marshal(event)
			if err != nil || string(got) != want {
				t.Errorf("%s event\n got %s (%v)\nwant %s", c.kind, got, err, want)
			}
		}
	}
}

func TestApiActResponseBytes(t *testing.T) {
	view := &ViewReadResult{Kind: ViewReadKindUnchanged, Gen: 2, Route: "/"}
	for want, answer := range map[string]ApiActResponse{
		`{"ok":true,"status":200,"babaId":"b","skill":"s","gen":0,"quiet":false,"notices":[],"view":{"kind":"unchanged","gen":2,"route":"/"}}`:                        {OK: true, Status: 200, BabaID: "b", Skill: "s", View: view},
		`{"ok":false,"status":202,"babaId":"b","skill":"s","gen":0,"waiting":null,"notices":[]}`:                                                                      {Status: 202, BabaID: "b", Skill: "s"},
		`{"ok":false,"status":422,"babaId":"b","skill":"s","gen":0,"reason":"","notices":[],"journalInvite":true}`:                                                    {Status: 422, BabaID: "b", Skill: "s", JournalInvite: true},
		`{"ok":false,"status":409,"babaId":"b","skill":"s","expectedGen":0,"currentGen":3,"view":{"route":"/","title":"T","facts":null,"actions":null},"notices":[]}`: {Status: 409, BabaID: "b", Skill: "s", CurrentGen: 3, ConflictView: &BabaView{Route: "/", Title: "T"}},
	} {
		got, err := json.Marshal(answer)
		if err != nil || string(got) != want {
			t.Errorf("answer = %s (%v), want %s", got, err, want)
		}
	}
}
