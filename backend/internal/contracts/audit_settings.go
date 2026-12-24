// Whether babas are recorded and what counts as trouble.
package contracts

// AuditSettings is the resolved audit logging and diagnostics threshold configuration.
type AuditSettings struct {
	SchemaVersion int                  `json:"schemaVersion"`
	Enabled       bool                 `json:"enabled"`
	Thresholds    DiagnosticThresholds `json:"thresholds"`
}

// AuditSettingsPatch holds the audit settings the person set. The defaults count for the others.
type AuditSettingsPatch struct {
	Enabled    *bool                      `json:"enabled,omitempty"`
	Thresholds *DiagnosticThresholdsPatch `json:"thresholds,omitempty"`
}

// AuditSettingsSnapshot is the audit settings that count, those of them the person set, and the file that keeps these.
type AuditSettingsSnapshot struct {
	Effective AuditSettings      `json:"effective"`
	Set       AuditSettingsPatch `json:"set"`
	File      string             `json:"file"`
}
