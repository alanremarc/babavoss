// Capability scope evaluation contracts, plus the three configuration layers.
package contracts

// ConfigLayer identifies one of the three scoped configuration layers.
type ConfigLayer string

const (
	LayerUser    ConfigLayer = "user"
	LayerProject ConfigLayer = "project"
	LayerLocal   ConfigLayer = "local"
)

// CapabilityEvalRequest carries all inputs needed to check a host call before it runs.
type CapabilityEvalRequest struct {
	Skill               string                  `json:"skill"`
	Capability          CapabilityName          `json:"capability"`
	WorkspaceRoot       string                  `json:"workspaceRoot"`
	Declared            *CapabilityDeclarations `json:"declared,omitempty"`
	TargetPath          string                  `json:"targetPath,omitempty"`
	CanonicalTargetPath string                  `json:"canonicalTargetPath,omitempty"`
	Command             string                  `json:"command,omitempty"`
	NetURL              string                  `json:"netUrl,omitempty"`
}

// CapabilityDecision is the verdict returned by EvaluateCapability.
type CapabilityDecision struct {
	Allowed bool      `json:"allowed"`
	Code    ErrorCode `json:"code,omitempty"`
	Reason  string    `json:"reason,omitempty"`
}
