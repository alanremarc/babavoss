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
	AuditKindTask    AuditEventKind = "task"
)

// AuditEvent is the tagged union of view, act, syscall, and task audit events.
type AuditEvent struct {
	TS           string         `json:"ts"`
	TaskID       string         `json:"taskId"`
	Skill        string         `json:"skill"`
	Actor        AuditActor     `json:"actor"`
	ProjectDir   string         `json:"projectDir,omitempty"`
	Scope        string         `json:"scope,omitempty"`
	BundleSha256 string         `json:"bundleSha256,omitempty"`
	Kind         AuditEventKind `json:"kind"`

	// View fields (Kind == AuditKindView; ViewBytes/DiffBytes/Route also optional on AuditKindAct)
	Route               string `json:"route,omitempty"`
	Gen                 int    `json:"gen,omitempty"`
	ViewBytes           int    `json:"viewBytes,omitempty"`
	DiffBytes           int    `json:"diffBytes,omitempty"`
	MaxFactBytes        int    `json:"maxFactBytes,omitempty"`
	MaxFactDepth        int    `json:"maxFactDepth,omitempty"`
	FactsHash           string `json:"factsHash,omitempty"`
	UndocumentedHandles int    `json:"undocumentedHandles,omitempty"`
	FullRead            bool   `json:"fullRead,omitempty"`

	// Act fields (Kind == AuditKindAct)
	Handle          string `json:"handle,omitempty"`
	GenBefore       int    `json:"genBefore,omitempty"`
	GenAfter        int    `json:"genAfter,omitempty"`
	Status          int    `json:"status,omitempty"`
	Quiet           bool   `json:"quiet,omitempty"`
	Offered         *bool  `json:"offered,omitempty"`
	HandleHasParams *bool  `json:"handleHasParams,omitempty"`
	EmptySummary    bool   `json:"emptySummary,omitempty"`
	EmptyDiff       bool   `json:"emptyDiff,omitempty"`

	// Host call fields (Kind == AuditKindSyscall). Handle and Route name the act or view that caused the call.
	Capability  CapabilityName `json:"capability,omitempty"`
	Label       string         `json:"label,omitempty"`
	CallKind    CallKind       `json:"callKind,omitempty"`
	Target      string         `json:"target,omitempty"`
	Outcome     CallOutcome    `json:"outcome,omitempty"`
	Code        ErrorCode      `json:"code,omitempty"`
	ExitCode    *int           `json:"exitCode,omitempty"`
	HTTPStatus  int            `json:"httpStatus,omitempty"`
	ResultBytes int            `json:"resultBytes,omitempty"`
	WaitMs      float64        `json:"waitMs,omitempty"`

	// Task fields (Kind == AuditKindTask)
	From TaskState `json:"from,omitempty"`
	To   TaskState `json:"to,omitempty"`

	// Shared fields (act/syscall/task reason; view/act/syscall latencyMs)
	Reason    string  `json:"reason,omitempty"`
	LatencyMs float64 `json:"latencyMs,omitempty"`
}

// MarshalJSON emits the exact field set for each AuditEvent kind, preserving zero values.
func (e AuditEvent) MarshalJSON() ([]byte, error) {
	switch e.Kind {
	case AuditKindView:
		return json.Marshal(struct {
			TS                  string         `json:"ts"`
			TaskID              string         `json:"taskId"`
			Skill               string         `json:"skill"`
			Actor               AuditActor     `json:"actor"`
			ProjectDir          string         `json:"projectDir,omitempty"`
			Scope               string         `json:"scope,omitempty"`
			BundleSha256        string         `json:"bundleSha256,omitempty"`
			Kind                AuditEventKind `json:"kind"`
			Route               string         `json:"route"`
			Gen                 int            `json:"gen"`
			ViewBytes           int            `json:"viewBytes"`
			DiffBytes           int            `json:"diffBytes"`
			MaxFactBytes        int            `json:"maxFactBytes,omitempty"`
			MaxFactDepth        int            `json:"maxFactDepth,omitempty"`
			FactsHash           string         `json:"factsHash,omitempty"`
			UndocumentedHandles int            `json:"undocumentedHandles,omitempty"`
			FullRead            bool           `json:"fullRead,omitempty"`
			LatencyMs           float64        `json:"latencyMs"`
		}{
			TS: e.TS, TaskID: e.TaskID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, BundleSha256: e.BundleSha256, Kind: e.Kind,
			Route: e.Route, Gen: e.Gen, ViewBytes: e.ViewBytes, DiffBytes: e.DiffBytes,
			MaxFactBytes: e.MaxFactBytes, MaxFactDepth: e.MaxFactDepth, FactsHash: e.FactsHash,
			UndocumentedHandles: e.UndocumentedHandles, FullRead: e.FullRead, LatencyMs: e.LatencyMs,
		})
	case AuditKindAct:
		return json.Marshal(struct {
			TS              string         `json:"ts"`
			TaskID          string         `json:"taskId"`
			Skill           string         `json:"skill"`
			Actor           AuditActor     `json:"actor"`
			ProjectDir      string         `json:"projectDir,omitempty"`
			Scope           string         `json:"scope,omitempty"`
			BundleSha256    string         `json:"bundleSha256,omitempty"`
			Kind            AuditEventKind `json:"kind"`
			Handle          string         `json:"handle"`
			Route           string         `json:"route,omitempty"`
			GenBefore       int            `json:"genBefore"`
			GenAfter        int            `json:"genAfter"`
			Status          int            `json:"status"`
			Quiet           bool           `json:"quiet"`
			Offered         *bool          `json:"offered,omitempty"`
			HandleHasParams *bool          `json:"handleHasParams,omitempty"`
			EmptySummary    bool           `json:"emptySummary,omitempty"`
			EmptyDiff       bool           `json:"emptyDiff,omitempty"`
			ViewBytes       int            `json:"viewBytes,omitempty"`
			DiffBytes       int            `json:"diffBytes,omitempty"`
			Reason          string         `json:"reason,omitempty"`
			LatencyMs       float64        `json:"latencyMs"`
		}{
			TS: e.TS, TaskID: e.TaskID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, BundleSha256: e.BundleSha256, Kind: e.Kind,
			Handle: e.Handle, Route: e.Route, GenBefore: e.GenBefore, GenAfter: e.GenAfter,
			Status: e.Status, Quiet: e.Quiet, Offered: e.Offered, HandleHasParams: e.HandleHasParams,
			EmptySummary: e.EmptySummary, EmptyDiff: e.EmptyDiff, ViewBytes: e.ViewBytes, DiffBytes: e.DiffBytes,
			Reason: e.Reason, LatencyMs: e.LatencyMs,
		})
	case AuditKindSyscall:
		return json.Marshal(struct {
			TS           string         `json:"ts"`
			TaskID       string         `json:"taskId"`
			Skill        string         `json:"skill"`
			Actor        AuditActor     `json:"actor"`
			ProjectDir   string         `json:"projectDir,omitempty"`
			Scope        string         `json:"scope,omitempty"`
			BundleSha256 string         `json:"bundleSha256,omitempty"`
			Kind         AuditEventKind `json:"kind"`
			Capability   CapabilityName `json:"capability"`
			Label        string         `json:"label,omitempty"`
			CallKind     CallKind       `json:"callKind,omitempty"`
			Target       string         `json:"target"`
			Handle       string         `json:"handle,omitempty"`
			Route        string         `json:"route,omitempty"`
			Outcome      CallOutcome    `json:"outcome"`
			Code         ErrorCode      `json:"code,omitempty"`
			ExitCode     *int           `json:"exitCode,omitempty"`
			HTTPStatus   int            `json:"httpStatus,omitempty"`
			ResultBytes  int            `json:"resultBytes"`
			Reason       string         `json:"reason,omitempty"`
			WaitMs       float64        `json:"waitMs,omitempty"`
			LatencyMs    float64        `json:"latencyMs"`
		}{
			TS: e.TS, TaskID: e.TaskID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, BundleSha256: e.BundleSha256, Kind: e.Kind,
			Capability: e.Capability, Label: e.Label, CallKind: e.CallKind, Target: e.Target,
			Handle: e.Handle, Route: e.Route, Outcome: e.Outcome, Code: e.Code, ExitCode: e.ExitCode,
			HTTPStatus: e.HTTPStatus, ResultBytes: e.ResultBytes, Reason: e.Reason,
			WaitMs: e.WaitMs, LatencyMs: e.LatencyMs,
		})
	case AuditKindTask:
		return json.Marshal(struct {
			TS           string         `json:"ts"`
			TaskID       string         `json:"taskId"`
			Skill        string         `json:"skill"`
			Actor        AuditActor     `json:"actor"`
			ProjectDir   string         `json:"projectDir,omitempty"`
			Scope        string         `json:"scope,omitempty"`
			BundleSha256 string         `json:"bundleSha256,omitempty"`
			Kind         AuditEventKind `json:"kind"`
			From         TaskState      `json:"from"`
			To           TaskState      `json:"to"`
			Reason       string         `json:"reason"`
		}{
			TS: e.TS, TaskID: e.TaskID, Skill: e.Skill, Actor: e.Actor,
			ProjectDir: e.ProjectDir, Scope: e.Scope, BundleSha256: e.BundleSha256, Kind: e.Kind,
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
	DiagnosticViewBloat            DiagnosticKind = "view_bloat"
	DiagnosticRefusalLoop          DiagnosticKind = "refusal_loop"
	DiagnosticConflictChurn        DiagnosticKind = "conflict_churn"
	DiagnosticSlowPath             DiagnosticKind = "slow_path"
	DiagnosticCapabilityDenied     DiagnosticKind = "capability_denied"
	DiagnosticUnstructuredFact     DiagnosticKind = "unstructured_fact"
	DiagnosticUnscopedRoute        DiagnosticKind = "unscoped_route"
	DiagnosticDiffAmplification    DiagnosticKind = "diff_amplification"
	DiagnosticOfferedHandleRefused DiagnosticKind = "offered_handle_refused"
	DiagnosticUndocumentedHandle   DiagnosticKind = "undocumented_handle"
	DiagnosticVagueAnswer          DiagnosticKind = "vague_answer"
	DiagnosticNoisyGenChurn        DiagnosticKind = "noisy_gen_churn"
	DiagnosticReadStorm            DiagnosticKind = "read_storm"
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
