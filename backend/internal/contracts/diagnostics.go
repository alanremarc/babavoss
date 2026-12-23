// What a diagnosis of the audit log finds, and the limits it uses.
package contracts

// DiagnosticKind classifies self-diagnostic signals detected from audit logs.
type DiagnosticKind string

const (
	DiagnosticViewBloat            DiagnosticKind = "view_bloat"
	DiagnosticRefusalLoop          DiagnosticKind = "refusal_loop"
	DiagnosticConflictChurn        DiagnosticKind = "conflict_churn"
	DiagnosticSlowPath             DiagnosticKind = "slow_path"
	DiagnosticUndeclaredPath       DiagnosticKind = "undeclared_path"
	DiagnosticUnnamedCall          DiagnosticKind = "unnamed_call"
	DiagnosticUnstructuredFact     DiagnosticKind = "unstructured_fact"
	DiagnosticUnscopedRoute        DiagnosticKind = "unscoped_route"
	DiagnosticDiffAmplification    DiagnosticKind = "diff_amplification"
	DiagnosticOfferedActionRefused DiagnosticKind = "offered_action_refused"
	DiagnosticUndocumentedAction   DiagnosticKind = "undocumented_action"
	DiagnosticVagueAnswer          DiagnosticKind = "vague_answer"
	DiagnosticNoisyGenChurn        DiagnosticKind = "noisy_gen_churn"
	DiagnosticReadStorm            DiagnosticKind = "read_storm"
)

// DiagnosticSeverity rates the impact of a diagnostic finding.
type DiagnosticSeverity string

const (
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
	SlowCallMs          int `json:"slowCallMs"`
	UndeclaredPathCount int `json:"undeclaredPathCount"`
}

// DiagnosticThresholdsPatch is a sparse override for DiagnosticThresholds.
type DiagnosticThresholdsPatch struct {
	MaxViewBytes        *float64 `json:"maxViewBytes,omitempty"`
	RefusalLoopCount    *float64 `json:"refusalLoopCount,omitempty"`
	ConflictChurnCount  *float64 `json:"conflictChurnCount,omitempty"`
	SlowViewMs          *float64 `json:"slowViewMs,omitempty"`
	SlowActMs           *float64 `json:"slowActMs,omitempty"`
	SlowCallMs          *float64 `json:"slowCallMs,omitempty"`
	UndeclaredPathCount *float64 `json:"undeclaredPathCount,omitempty"`
}

// DiagnosticReport summarizes audit event counts and flagged findings.
type DiagnosticReport struct {
	TotalEvents int                    `json:"totalEvents"`
	ByKind      map[AuditEventKind]int `json:"byKind"`
	Findings    []DiagnosticFinding    `json:"findings"`
}
