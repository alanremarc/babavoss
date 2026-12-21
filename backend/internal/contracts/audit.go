// Append-only audit event schema, audit settings, and self-diagnostics report contracts.
package contracts

import "encoding/json"

// AuditActor identifies who initiated an audited action.
type AuditActor string

const (
	AuditActorAgent  AuditActor = "agent"
	AuditActorPerson AuditActor = "person"
	AuditActorSystem AuditActor = "system"
)

// AuditEventKind discriminates the four audit event shapes.
type AuditEventKind string

const (
	AuditKindView    AuditEventKind = "view"
	AuditKindAct     AuditEventKind = "act"
	AuditKindSyscall AuditEventKind = "syscall"
	AuditKindPage    AuditEventKind = "page"
)

// AuditEvent is the tagged union of view, act, syscall, and page audit events.
type AuditEvent struct {
	TS         string         `json:"ts"`
	PageID     string         `json:"pageId"`
	Skill      string         `json:"skill"`
	Actor      AuditActor     `json:"actor"`
	ProjectDir string         `json:"projectDir,omitempty"`
	Scope      string         `json:"scope,omitempty"`
	Kind       AuditEventKind `json:"kind"`

	// View fields (Kind == AuditKindView)
	Route     string `json:"route,omitempty"`
	Gen       int    `json:"gen,omitempty"`
	ViewBytes int    `json:"viewBytes,omitempty"`
	DiffBytes int    `json:"diffBytes,omitempty"`

	// Act fields (Kind == AuditKindAct)
	Handle    string `json:"handle,omitempty"`
	GenBefore int    `json:"genBefore,omitempty"`
	GenAfter  int    `json:"genAfter,omitempty"`
	Status    int    `json:"status,omitempty"`
	Quiet     bool   `json:"quiet,omitempty"`
	Via       string `json:"via,omitempty"`

	// Syscall fields (Kind == AuditKindSyscall)
	Capability CapabilityName `json:"capability,omitempty"`
	Target     string         `json:"target,omitempty"`
	Decision   string         `json:"decision,omitempty"`

	// Page fields (Kind == AuditKindPage)
	From PageState `json:"from,omitempty"`
	To   PageState `json:"to,omitempty"`

	// Shared fields (act/syscall/page reason; view/act/syscall latencyMs)
	Reason    string  `json:"reason,omitempty"`
	LatencyMs float64 `json:"latencyMs,omitempty"`
}

// MarshalJSON emits the exact field set for each AuditEvent kind, preserving zero values.
func (e AuditEvent) MarshalJSON() ([]byte, error) {
	switch e.Kind {
	case AuditKindView:
		return json.Marshal(struct {
			TS         string         `json:"ts"`
			PageID     string         `json:"pageId"`
			Skill      string         `json:"skill"`
			Actor      AuditActor     `json:"actor"`
			ProjectDir string         `json:"projectDir,omitempty"`
			Scope      string         `json:"scope,omitempty"`
			Kind       AuditEventKind `json:"kind"`
			Route      string         `json:"route"`
			Gen        int            `json:"gen"`
			ViewBytes  int            `json:"viewBytes"`
			DiffBytes  int            `json:"diffBytes"`
			LatencyMs  float64        `json:"latencyMs"`
		}{
			TS: e.TS, PageID: e.PageID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, Kind: e.Kind,
			Route: e.Route, Gen: e.Gen, ViewBytes: e.ViewBytes,
			DiffBytes: e.DiffBytes, LatencyMs: e.LatencyMs,
		})
	case AuditKindAct:
		return json.Marshal(struct {
			TS         string         `json:"ts"`
			PageID     string         `json:"pageId"`
			Skill      string         `json:"skill"`
			Actor      AuditActor     `json:"actor"`
			ProjectDir string         `json:"projectDir,omitempty"`
			Scope      string         `json:"scope,omitempty"`
			Kind       AuditEventKind `json:"kind"`
			Handle     string         `json:"handle"`
			GenBefore  int            `json:"genBefore"`
			GenAfter   int            `json:"genAfter"`
			Status     int            `json:"status"`
			Quiet      bool           `json:"quiet"`
			Reason     string         `json:"reason,omitempty"`
			Via        string         `json:"via,omitempty"`
			LatencyMs  float64        `json:"latencyMs"`
		}{
			TS: e.TS, PageID: e.PageID, Skill: e.Skill, Actor: e.Actor, Via: e.Via,
			ProjectDir: e.ProjectDir, Scope: e.Scope, Kind: e.Kind,
			Handle: e.Handle, GenBefore: e.GenBefore, GenAfter: e.GenAfter,
			Status: e.Status, Quiet: e.Quiet, Reason: e.Reason, LatencyMs: e.LatencyMs,
		})
	case AuditKindSyscall:
		return json.Marshal(struct {
			TS         string         `json:"ts"`
			PageID     string         `json:"pageId"`
			Skill      string         `json:"skill"`
			Actor      AuditActor     `json:"actor"`
			ProjectDir string         `json:"projectDir,omitempty"`
			Scope      string         `json:"scope,omitempty"`
			Kind       AuditEventKind `json:"kind"`
			Capability CapabilityName `json:"capability"`
			Target     string         `json:"target"`
			Decision   string         `json:"decision"`
			Reason     string         `json:"reason,omitempty"`
			LatencyMs  float64        `json:"latencyMs"`
		}{
			TS: e.TS, PageID: e.PageID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, Kind: e.Kind,
			Capability: e.Capability, Target: e.Target, Decision: e.Decision,
			Reason: e.Reason, LatencyMs: e.LatencyMs,
		})
	case AuditKindPage:
		return json.Marshal(struct {
			TS         string         `json:"ts"`
			PageID     string         `json:"pageId"`
			Skill      string         `json:"skill"`
			Actor      AuditActor     `json:"actor"`
			ProjectDir string         `json:"projectDir,omitempty"`
			Scope      string         `json:"scope,omitempty"`
			Kind       AuditEventKind `json:"kind"`
			From       PageState      `json:"from"`
			To         PageState      `json:"to"`
			Reason     string         `json:"reason"`
		}{
			TS: e.TS, PageID: e.PageID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, Kind: e.Kind,
			From: e.From, To: e.To, Reason: e.Reason,
		})
	default:
		type alias AuditEvent
		return json.Marshal(alias(e))
	}
}

// DiagnosticKind classifies self-diagnostic signals detected from audit logs.
type DiagnosticKind string

const (
	DiagnosticViewBloat        DiagnosticKind = "view_bloat"
	DiagnosticRefusalLoop      DiagnosticKind = "refusal_loop"
	DiagnosticConflictChurn    DiagnosticKind = "conflict_churn"
	DiagnosticSlowPath         DiagnosticKind = "slow_path"
	DiagnosticCapabilityDenied DiagnosticKind = "capability_denied"
	DiagnosticUnusedCapability DiagnosticKind = "unused_capability"
)

// DiagnosticSeverity rates the impact of a diagnostic finding.
type DiagnosticSeverity string

const (
	SeverityInfo  DiagnosticSeverity = "info"
	SeverityWarn  DiagnosticSeverity = "warn"
	SeverityError DiagnosticSeverity = "error"
)

// DiagnosticFinding is a single self-diagnostic issue flagged by AnalyzeAuditEvents.
type DiagnosticFinding struct {
	Kind     DiagnosticKind     `json:"kind"`
	Severity DiagnosticSeverity `json:"severity"`
	Skill    string             `json:"skill"`
	Message  string             `json:"message"`
	Count    *int               `json:"count,omitempty"`
	Metric   *float64           `json:"metric,omitempty"`
	Target   string             `json:"target,omitempty"`
}

// DiagnosticThresholds configures detection limits for AnalyzeAuditEvents.
type DiagnosticThresholds struct {
	MaxViewBytes        int `json:"maxViewBytes"`
	RefusalLoopCount    int `json:"refusalLoopCount"`
	ConflictChurnCount  int `json:"conflictChurnCount"`
	SlowViewMs          int `json:"slowViewMs"`
	SlowActMs           int `json:"slowActMs"`
	SlowSyscallMs       int `json:"slowSyscallMs"`
	CapabilityDenyCount int `json:"capabilityDenyCount"`
}

// DiagnosticThresholdsPatch is a sparse override for DiagnosticThresholds.
type DiagnosticThresholdsPatch struct {
	MaxViewBytes        *float64 `json:"maxViewBytes,omitempty"`
	RefusalLoopCount    *float64 `json:"refusalLoopCount,omitempty"`
	ConflictChurnCount  *float64 `json:"conflictChurnCount,omitempty"`
	SlowViewMs          *float64 `json:"slowViewMs,omitempty"`
	SlowActMs           *float64 `json:"slowActMs,omitempty"`
	SlowSyscallMs       *float64 `json:"slowSyscallMs,omitempty"`
	CapabilityDenyCount *float64 `json:"capabilityDenyCount,omitempty"`
}

// DiagnosticReport summarizes audit event counts and flagged findings.
type DiagnosticReport struct {
	TotalEvents int                    `json:"totalEvents"`
	ByKind      map[AuditEventKind]int `json:"byKind"`
	Findings    []DiagnosticFinding    `json:"findings"`
}

// AuditSettings is the resolved audit logging and diagnostics threshold configuration.
type AuditSettings struct {
	SchemaVersion int                  `json:"schemaVersion"`
	Enabled       bool                 `json:"enabled"`
	Thresholds    DiagnosticThresholds `json:"thresholds"`
}

// AuditSettingsPatch is a sparse override layer for AuditSettings.
type AuditSettingsPatch struct {
	Enabled    *bool                      `json:"enabled,omitempty"`
	Thresholds *DiagnosticThresholdsPatch `json:"thresholds,omitempty"`
}

// AuditSettingsLayers holds sanitized per-layer patches for audit settings.
type AuditSettingsLayers struct {
	User    AuditSettingsPatch  `json:"user"`
	Project *AuditSettingsPatch `json:"project,omitempty"`
	Local   *AuditSettingsPatch `json:"local,omitempty"`
}

// AuditSettingsOrigins tracks provenance of enabled and each threshold key.
type AuditSettingsOrigins struct {
	Enabled    SettingsLayerOrigin            `json:"enabled"`
	Thresholds map[string]SettingsLayerOrigin `json:"thresholds"`
}

// LayeredAuditSettings combines effective audit settings, layers, file paths, and origins.
type LayeredAuditSettings struct {
	Effective AuditSettings        `json:"effective"`
	Layers    AuditSettingsLayers  `json:"layers"`
	Files     LayerFiles           `json:"files"`
	Origins   AuditSettingsOrigins `json:"origins"`
}
