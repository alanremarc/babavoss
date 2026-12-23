// The check of a host call against the paths a blueprint declares, plus the three configuration layers.
package contracts

// ConfigLayer identifies one of the three scoped configuration layers.
type ConfigLayer string

const (
	LayerPerson ConfigLayer = "person"
	LayerHome   ConfigLayer = "home"
	LayerLocal  ConfigLayer = "local"
)

// CallCheck carries all inputs needed to check a host call before it runs.
type CallCheck struct {
	Skill               string         `json:"skill"`
	Call                HostCallName   `json:"call"`
	HomeDir             string         `json:"homeDir"`
	Declared            *DeclaredPaths `json:"declared,omitempty"`
	TargetPath          string         `json:"targetPath,omitempty"`
	CanonicalTargetPath string         `json:"canonicalTargetPath,omitempty"`
	Command             string         `json:"command,omitempty"`
	NetURL              string         `json:"netUrl,omitempty"`
}

// CallVerdict is the verdict returned by CheckCall.
type CallVerdict struct {
	Allowed bool      `json:"allowed"`
	Code    ErrorCode `json:"code,omitempty"`
	Reason  string    `json:"reason,omitempty"`
}
