// Capability permission grants, store schema, and policy evaluation result contracts.
package contracts

// ConfigLayer identifies one of the three scoped configuration layers.
type ConfigLayer string

const (
	LayerUser    ConfigLayer = "user"
	LayerProject ConfigLayer = "project"
	LayerLocal   ConfigLayer = "local"
)

// PermissionGrant is a human-approved, SHA-256-pinned capability grant (or local revocation tombstone).
type PermissionGrant struct {
	BundleSha256  string                 `json:"bundleSha256"`
	GrantedAt     string                 `json:"grantedAt"`
	Mode          SkillBundleMode        `json:"mode,omitempty"`
	WorkspaceRoot string                 `json:"workspaceRoot,omitempty"`
	Capabilities  CapabilityDeclarations `json:"capabilities"`
	Revoked       bool                   `json:"revoked,omitempty"`
}

// PermissionStoreData is the on-disk schema for permissions.json / permissions.local.json.
type PermissionStoreData struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Grants        map[string]PermissionGrant `json:"grants"`
}

// PermissionLayerFiles records the backing file paths for each permission layer.
type PermissionLayerFiles struct {
	User    string `json:"user,omitempty"`
	Project string `json:"project,omitempty"`
	Local   string `json:"local,omitempty"`
}

// EffectiveSkillPermission is the resolved grant and provenance for a single skill across layers.
type EffectiveSkillPermission struct {
	Grant          *PermissionGrant                `json:"grant"`
	EffectiveLayer ConfigLayer                     `json:"effectiveLayer,omitempty"`
	RevokedLocally bool                            `json:"revokedLocally,omitempty"`
	ByLayer        map[ConfigLayer]PermissionGrant `json:"byLayer"`
}

// CapabilityEvalRequest carries all inputs needed by the pure capability policy evaluator.
type CapabilityEvalRequest struct {
	Skill               string                  `json:"skill"`
	Capability          CapabilityName          `json:"capability"`
	BundleSha256        string                  `json:"bundleSha256"`
	BundleMode          SkillBundleMode         `json:"bundleMode"`
	WorkspaceRoot       string                  `json:"workspaceRoot"`
	Declared            *CapabilityDeclarations `json:"declared,omitempty"`
	TargetPath          string                  `json:"targetPath,omitempty"`
	CanonicalTargetPath string                  `json:"canonicalTargetPath,omitempty"`
	Command             string                  `json:"command,omitempty"`
	Cwd                 string                  `json:"cwd,omitempty"`
	CanonicalCwd        string                  `json:"canonicalCwd,omitempty"`
	NetURL              string                  `json:"netUrl,omitempty"`
	Guardrails          GuardrailsMode          `json:"guardrails,omitempty"`
	RevokedLocally      bool                    `json:"revokedLocally,omitempty"`
}

// CapabilityDecision is the allow/deny verdict returned by EvaluateCapability.
type CapabilityDecision struct {
	Allowed bool      `json:"allowed"`
	Code    ErrorCode `json:"code,omitempty"`
	Reason  string    `json:"reason,omitempty"`
}
