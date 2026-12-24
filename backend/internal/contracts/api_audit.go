// HTTP bodies for the audit log, its settings, and its diagnosis.
package contracts

// ApiAuditResponse is returned by GET /__api/audit.
type ApiAuditResponse struct {
	BabaID   string                 `json:"babaId,omitempty"`
	Skill    string                 `json:"skill,omitempty"`
	Scope    string                 `json:"scope,omitempty"`
	HomeSlug string                 `json:"homeSlug,omitempty"`
	Events   []AuditEvent           `json:"events"`
	Journal  []JournalEntry         `json:"journal"`
	Report   DiagnosticReport       `json:"report"`
	Settings *AuditSettingsSnapshot `json:"settings,omitempty"`
}

// ApiAuditSettingsPatchRequest is sent to PATCH /__api/audit/settings.
type ApiAuditSettingsPatchRequest struct {
	AuditSettingsPatch
	// Reset drops everything the person set.
	Reset bool `json:"reset,omitempty"`
}

// ApiDiagnoseResponse is returned by GET /__api/diagnose.
type ApiDiagnoseResponse struct {
	BabaID string           `json:"babaId,omitempty"`
	Report DiagnosticReport `json:"report"`
}
