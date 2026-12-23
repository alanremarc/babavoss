// The names, parameters, and results of host calls.
package contracts

// HostCallName names one host call.
type HostCallName string

const (
	CallFsRead         HostCallName = "host.fs.read"
	CallFsWrite        HostCallName = "host.fs.write"
	CallFsWatch        HostCallName = "host.fs.watch"
	CallExec           HostCallName = "host.exec"
	CallNet            HostCallName = "host.net"
	CallBlueprintRead  HostCallName = "host.blueprint.read"
	CallBlueprintWrite HostCallName = "host.blueprint.write"
	CallBlueprintWatch HostCallName = "host.blueprint.watch"
)

// FsReadParams are parameters for host.fs.read.
type FsReadParams struct {
	CallLabel
	Path     string `json:"path"`
	Encoding string `json:"encoding,omitempty"`
	ListDir  bool   `json:"listDir,omitempty"`
}

// FsReadResult is the result of host.fs.read.
type FsReadResult struct {
	Path    string    `json:"path"`
	Content *string   `json:"content,omitempty"`
	Entries *[]string `json:"entries,omitempty"`
}

// FsWriteParams are parameters for host.fs.write.
type FsWriteParams struct {
	CallLabel
	Path     string  `json:"path"`
	Content  *string `json:"content,omitempty"`
	Encoding string  `json:"encoding,omitempty"`
	Remove   bool    `json:"remove,omitempty"`
}

// FsWriteResult is the result of host.fs.write.
type FsWriteResult struct {
	Path         string `json:"path"`
	BytesWritten *int   `json:"bytesWritten,omitempty"`
	Removed      bool   `json:"removed,omitempty"`
}

// FsWatchParams are parameters for host.fs.watch.
type FsWatchParams struct {
	CallLabel
	Path string `json:"path"`
}

// FsWatchResult is the result of host.fs.watch and host.blueprint.watch.
type FsWatchResult struct {
	WatchID string `json:"watchId"`
}

// FsWatchEvent is emitted when a watched path changes or is renamed.
type FsWatchEvent struct {
	WatchID   string `json:"watchId"`
	Path      string `json:"path"`
	EventType string `json:"eventType"`
	// Version is set for blueprint state: the version the file has now.
	Version string `json:"version,omitempty"`
}

// ExecParams are parameters for host.exec.
type ExecParams struct {
	CallLabel
	Command   string   `json:"command"`
	Args      []string `json:"args,omitempty"`
	Cwd       string   `json:"cwd,omitempty"`
	TimeoutMs int      `json:"timeoutMs,omitempty"`
}

// ExecResult is the result of host.exec.
type ExecResult struct {
	ExitCode int    `json:"exitCode"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr"`
}

// NetParams are parameters for host.net.
type NetParams struct {
	CallLabel
	URL     string            `json:"url"`
	Method  string            `json:"method,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	Body    *string           `json:"body,omitempty"`
}

// NetResult is the result of host.net.
type NetResult struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// BlueprintWriteResult is the result of host.blueprint.write: the version the state has now.
type BlueprintWriteResult struct {
	Version string `json:"version"`
}

// BlueprintState is the state a blueprint shares between its babas in one home. Version changes with the content, so a
// write that names an older version is refused.
type BlueprintState struct {
	State   any    `json:"state"`
	Version string `json:"version"`
}
