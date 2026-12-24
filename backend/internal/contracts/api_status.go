// HTTP bodies for the state of the voss: its health, its service, and its restart.
package contracts

// VossRunMode reports whether the voss runs only until it is stopped, or as an installed service.
type VossRunMode string

const (
	VossRunModeTemporary VossRunMode = "temporary"
	VossRunModeService   VossRunMode = "service"
)

// ServiceManagerKind identifies the OS background service manager.
type ServiceManagerKind string

const (
	ServiceManagerSystemd ServiceManagerKind = "systemd"
	ServiceManagerLaunchd ServiceManagerKind = "launchd"
	ServiceManagerNone    ServiceManagerKind = "none"
)

// ServiceStatus describes the background service installation and runtime status.
type ServiceStatus struct {
	Supported      bool               `json:"supported"`
	Platform       string             `json:"platform"`
	Manager        ServiceManagerKind `json:"manager"`
	Installed      bool               `json:"installed"`
	Active         bool               `json:"active"`
	UnitFile       string             `json:"unitFile,omitempty"`
	InstallCommand string             `json:"installCommand"`
	RemoveCommand  string             `json:"removeCommand"`
}

// VossHealth reports what the voss uses and runs now.
type VossHealth struct {
	Status         string  `json:"status"`
	RSSBytes       int64   `json:"rssBytes"`
	HeapUsedBytes  int64   `json:"heapUsedBytes"`
	HeapTotalBytes int64   `json:"heapTotalBytes"`
	CPUPercent     float64 `json:"cpuPercent"`
	AwakeBabas     int     `json:"awakeBabas"`
	ShownBabas     int     `json:"shownBabas"`
	SSEClients     int     `json:"sseClients"`
	HeldCalls      int     `json:"heldCalls"`
}

// ApiStatusResponse is returned by GET /__api/status.
type ApiStatusResponse struct {
	PID  int `json:"pid"`
	Port int `json:"port"`
	// Address is the voss as the address of a baba writes it.
	Address  string        `json:"address"`
	Version  string        `json:"version"`
	DataDir  string        `json:"dataDir"`
	UptimeMs int64         `json:"uptimeMs"`
	VM       string        `json:"vm"`
	Mode     VossRunMode   `json:"mode"`
	Service  ServiceStatus `json:"service"`
	Health   VossHealth    `json:"health"`
}

// ApiServiceActionResponse is returned by POST /__api/service/install and /__api/service/remove.
type ApiServiceActionResponse struct {
	OK         bool          `json:"ok"`
	Action     string        `json:"action"`
	UnitFile   string        `json:"unitFile,omitempty"`
	HandingOff bool          `json:"handingOff,omitempty"`
	Service    ServiceStatus `json:"service"`
	Message    string        `json:"message,omitempty"`
}

// ApiRestartResponse is returned by POST /__api/restart.
type ApiRestartResponse struct {
	OK      bool        `json:"ok"`
	Mode    VossRunMode `json:"mode"`
	Message string      `json:"message"`
}
