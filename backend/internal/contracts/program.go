// Skill VM program global contract, ViewSnapshot, ActResult, and host capability parameter/result types.
package contracts

// ActionParam describes a single parameter accepted by a program an action.
type ActionParam struct {
	Type        string `json:"type"`
	Required    bool   `json:"required,omitempty"`
	Description string `json:"description,omitempty"`
}

// ActionDescriptor describes an an action exposed by a baba view.
type ActionDescriptor struct {
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	Params      map[string]ActionParam `json:"params,omitempty"`
}

// ViewSnapshot is the structured view returned by window.__baba.view(route).
type ViewSnapshot struct {
	Route   string             `json:"route"`
	Title   string             `json:"title"`
	Facts   map[string]any     `json:"facts"`
	Actions []ActionDescriptor `json:"actions"`
	Links   []string           `json:"links,omitempty"`
}

// ActResult is the union result of window.__baba.act(action, payload) (success or 422 refusal).
type ActResult struct {
	OK      bool   `json:"ok"`
	Status  int    `json:"status,omitempty"`
	Quiet   bool   `json:"quiet,omitempty"`
	Route   string `json:"route,omitempty"`
	Summary string `json:"summary,omitempty"`
	Reason  string `json:"reason,omitempty"`
}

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
