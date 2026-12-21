package contracts

import (
	"encoding/json"
	"testing"
)

func TestErrorCodesAndCapabilities(t *testing.T) {
	if E_CAPABILITY_DENIED != "E_CAPABILITY_DENIED" {
		t.Fatalf("unexpected E_CAPABILITY_DENIED: %q", E_CAPABILITY_DENIED)
	}
	if E_STALE_GEN != "E_STALE_GEN" {
		t.Fatalf("unexpected E_STALE_GEN: %q", E_STALE_GEN)
	}
	if E_REFUSED != "E_REFUSED" {
		t.Fatalf("unexpected E_REFUSED: %q", E_REFUSED)
	}
	if E_HASH_MISMATCH != "E_HASH_MISMATCH" {
		t.Fatalf("unexpected E_HASH_MISMATCH: %q", E_HASH_MISMATCH)
	}

	wantCaps := []CapabilityName{
		"host.fs.read",
		"host.fs.write",
		"host.fs.watch",
		"host.exec",
		"host.net",
	}
	if len(CapabilityNames) != len(wantCaps) {
		t.Fatalf("expected %d capabilities, got %d", len(wantCaps), len(CapabilityNames))
	}
	for i, want := range wantCaps {
		if CapabilityNames[i] != want {
			t.Fatalf("CapabilityNames[%d] = %q, want %q", i, CapabilityNames[i], want)
		}
		if !IsValidCapabilityName(string(want)) {
			t.Fatalf("expected %q to be valid", want)
		}
	}
	if IsValidCapabilityName("host.magic") {
		t.Fatalf("expected host.magic to be invalid")
	}

	errShape := SurfaceErrorShape{Code: E_NOT_FOUND, Message: "missing task"}
	if errShape.Error() != "E_NOT_FOUND: missing task" {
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
			Handles: HandleDiff{Added: []HandleDescriptor{}, Removed: []string{}, Changed: []HandleDescriptor{}},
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
		TaskID:    "p-1",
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
	for _, required := range []string{"ts", "taskId", "skill", "actor", "kind", "route", "gen", "viewBytes", "diffBytes", "latencyMs"} {
		if _, ok := m[required]; !ok {
			t.Fatalf("missing required field %q in %s", required, string(b))
		}
	}
	if _, hasQuiet := m["quiet"]; hasQuiet {
		t.Fatalf("unexpected quiet field on view event: %s", string(b))
	}

	actEv := AuditEvent{
		TS:        "2026-12-17T20:00:01Z",
		TaskID:    "p-1",
		Skill:     "board",
		Actor:     AuditActorAgent,
		Kind:      AuditKindAct,
		Handle:    "move",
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

func TestRpcAndApiActResponseJSONParity(t *testing.T) {
	lease := RpcDaemonToClient{
		Type:        "lease_assigned",
		Role:        LeaseRoleLeader,
		ClientID:    "br-1",
		Gen:         0,
		HasSnapshot: false,
	}
	b, err := json.Marshal(lease)
	if err != nil {
		t.Fatalf("marshal lease failed: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal failed: %v", err)
	}
	if m["gen"] != float64(0) || m["hasSnapshot"] != false {
		t.Fatalf("expected gen:0 and hasSnapshot:false in %s", string(b))
	}
	if _, hasSnap := m["snapshot"]; hasSnap {
		t.Fatalf("expected snapshot omitted when hasSnapshot=false: %s", string(b))
	}

	conflict := ApiActResponse{
		OK:          false,
		Status:      409,
		TaskID:      "p-1",
		Skill:       "notes",
		ExpectedGen: 0,
		CurrentGen:  2,
		Notices:     nil,
	}
	b, err = json.Marshal(conflict)
	if err != nil {
		t.Fatalf("marshal conflict failed: %v", err)
	}
	m = nil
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

	taskSnap := TaskSnapshot{
		TaskID:            "p-1",
		Skill:             "notes",
		ProjectDir:        "/work",
		State:             TaskStateClosed,
		Runtime:           TaskRuntimeClosed,
		LeaderClientID:    nil,
		FollowerClientIDs: []string{},
		Gen:               0,
		Route:             "/",
		CreatedAt:         "2026-12-17T20:00:00Z",
		UpdatedAt:         "2026-12-17T20:00:00Z",
	}
	b, err = json.Marshal(taskSnap)
	if err != nil {
		t.Fatalf("marshal TaskSnapshot failed: %v", err)
	}
	m = nil
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal TaskSnapshot failed: %v", err)
	}
	v, hasLeader := m["leaderClientId"]
	if !hasLeader || v != nil {
		t.Fatalf("expected leaderClientId:null in %s", string(b))
	}
}

func TestLegacyPageRecordsReadAsTasks(t *testing.T) {
	var save SaveEnvelope
	if err := json.Unmarshal([]byte(`{"schemaVersion":1,"pageId":"review-1","skill":"review","gen":3}`), &save); err != nil {
		t.Fatalf("save: %v", err)
	}
	if save.TaskID != "review-1" || save.Gen != 3 {
		t.Fatalf("legacy save read as %+v", save)
	}

	var snap TaskSnapshotFile
	if err := json.Unmarshal([]byte(`{"schemaVersion":1,"meta":{"id":"s1","pageId":"review-1","gen":2}}`), &snap); err != nil {
		t.Fatalf("snapshot: %v", err)
	}
	if snap.Meta.TaskID != "review-1" || snap.Meta.ID != "s1" {
		t.Fatalf("legacy snapshot read as %+v", snap.Meta)
	}

	var entry JournalEntry
	if err := json.Unmarshal([]byte(`{"ts":"t","skill":"review","text":"x","pageId":"review-1"}`), &entry); err != nil {
		t.Fatalf("journal: %v", err)
	}
	if entry.TaskID != "review-1" {
		t.Fatalf("legacy journal entry read as %+v", entry)
	}

	var ev AuditEvent
	if err := json.Unmarshal([]byte(`{"ts":"t","pageId":"review-1","skill":"review","kind":"page","from":"CLOSED","to":"BROWSER"}`), &ev); err != nil {
		t.Fatalf("audit: %v", err)
	}
	if ev.TaskID != "review-1" || ev.Kind != AuditKindTask || ev.To != TaskStateBrowser {
		t.Fatalf("legacy audit event read as %+v", ev)
	}

	for old, want := range map[string]AuditEvent{
		`"decision":"allow"`: {Outcome: CallOK},
		`"decision":"deny"`:  {Outcome: CallFailed, Code: E_CAPABILITY_DENIED},
	} {
		var call AuditEvent
		if err := json.Unmarshal([]byte(`{"ts":"t","taskId":"r","skill":"review","actor":"system","kind":"syscall","capability":"host.exec","target":"git",`+old+`,"latencyMs":3}`), &call); err != nil {
			t.Fatalf("host call: %v", err)
		}
		if call.Outcome != want.Outcome || call.Code != want.Code || call.Target != "git" || call.LatencyMs != 3 {
			t.Fatalf("legacy host call %s read as %+v", old, call)
		}
	}

	var current AuditEvent
	if err := json.Unmarshal([]byte(`{"ts":"t","taskId":"review-2","skill":"review","kind":"view","gen":4}`), &current); err != nil {
		t.Fatalf("current audit: %v", err)
	}
	if current.TaskID != "review-2" || current.Kind != AuditKindView || current.Gen != 4 {
		t.Fatalf("current audit event read as %+v", current)
	}
}
