// Whether babas are recorded and what counts as trouble, in the three layers of settings.
package contracts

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
	Person AuditSettingsPatch  `json:"person"`
	Home   *AuditSettingsPatch `json:"home,omitempty"`
	Local  *AuditSettingsPatch `json:"local,omitempty"`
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
