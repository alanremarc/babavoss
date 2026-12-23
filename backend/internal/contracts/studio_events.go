// Server-sent events that tell Studio what changed.
package contracts

// StudioEventKind categorizes server-sent events broadcast to Baba Studio UI clients.
type StudioEventKind string

const (
	StudioEventBabasChanged    StudioEventKind = "babas_changed"
	StudioEventHomesChanged    StudioEventKind = "homes_changed"
	StudioEventSkillsChanged   StudioEventKind = "skills_changed"
	StudioEventSettingsChanged StudioEventKind = "settings_changed"
	StudioEventAuditEvent      StudioEventKind = "audit_event"
	StudioEventBabaReloaded    StudioEventKind = "baba_reloaded"
	StudioEventCallsChanged    StudioEventKind = "calls_changed"
)

// StudioEvent is an SSE event envelope pushed by /__api/events.
type StudioEvent struct {
	Type    StudioEventKind `json:"type"`
	At      string          `json:"at"`
	Payload any             `json:"payload,omitempty"`
}
