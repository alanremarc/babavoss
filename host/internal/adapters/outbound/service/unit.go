// The unit file of the service for each system, and the commands that start, stop, and ask for it.
package service

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	systemdUnit  = "babavoss.service"
	launchdLabel = "org.babavoss.daemon"
)

type unit struct {
	file string
	text string

	beforeStart [][]string // may fail
	start       [][]string
	disable     [][]string // while the file is still there
	stop        [][]string // once it is gone
	restart     [][]string

	inspect   []string
	isRunning func(output string) bool // of an inspect that did not fail
}

func newUnit(spec Spec) *unit {
	switch spec.GOOS {
	case "linux":
		return systemd(spec)
	case "darwin":
		return launchd(spec)
	default:
		return nil
	}
}

func logFile(spec Spec) string { return filepath.Join(spec.DataDir, "run", "babavoss.log") }

// environment is what the daemon needs to know. PATH is the person's, so that host.exec finds their commands.
func environment(spec Spec) [][2]string {
	vars := [][2]string{
		{"BABAVOSS_MODE", "service"},
		{"BABAVOSS_DATA", spec.DataDir},
		{"BABAVOSS_PORT", strconv.Itoa(spec.Port)},
		{"PATH", os.Getenv("PATH")},
	}
	if spec.DistDir != "" {
		vars = append(vars, [2]string{"BABAVOSS_DIST", spec.DistDir})
	}
	return vars
}

func systemd(spec Spec) *unit {
	quote := strings.NewReplacer(`\`, `\\`, `"`, `\"`, `%`, `%%`)
	word := func(text string) string { return `"` + quote.Replace(text) + `"` }

	var command, vars strings.Builder
	for i, arg := range append([]string{spec.Executable}, spec.Args...) {
		if i > 0 {
			command.WriteByte(' ')
		}
		command.WriteString(strings.ReplaceAll(word(arg), "$", "$$")) // only a command line has variables
	}
	for _, pair := range environment(spec) {
		fmt.Fprintf(&vars, "Environment=%s\n", word(pair[0]+"="+pair[1]))
	}
	log := strings.ReplaceAll(logFile(spec), "%", "%%")

	systemctl := func(args ...string) []string { return append([]string{"systemctl", "--user"}, args...) }
	return &unit{
		file: filepath.Join(spec.HomeDir, ".config", "systemd", "user", systemdUnit),
		// KillMode: only the daemon stops with the service. What a program started, like a dev server, goes on.
		text: `[Unit]
Description=Baba Voss daemon
After=network.target

[Service]
ExecStart=` + command.String() + `
` + vars.String() + `StandardOutput=append:` + log + `
StandardError=append:` + log + `
Restart=on-failure
RestartSec=1
KillMode=process

[Install]
WantedBy=default.target
`,
		start:     [][]string{systemctl("daemon-reload"), systemctl("enable", systemdUnit), systemctl("restart", systemdUnit)},
		disable:   [][]string{systemctl("disable", systemdUnit)},
		stop:      [][]string{systemctl("daemon-reload"), systemctl("stop", systemdUnit)},
		restart:   [][]string{systemctl("restart", systemdUnit)},
		inspect:   systemctl("is-active", systemdUnit),
		isRunning: func(string) bool { return true }, // is-active fails otherwise
	}
}

func launchd(spec Spec) *unit {
	escape := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace
	var command, vars strings.Builder
	for _, arg := range append([]string{spec.Executable}, spec.Args...) {
		fmt.Fprintf(&command, "\n    <string>%s</string>", escape(arg))
	}
	for _, pair := range environment(spec) {
		fmt.Fprintf(&vars, "\n    <key>%s</key><string>%s</string>", pair[0], escape(pair[1]))
	}
	log := escape(logFile(spec))
	file := filepath.Join(spec.HomeDir, "Library", "LaunchAgents", launchdLabel+".plist")
	domain := fmt.Sprintf("gui/%d", os.Getuid())
	target := domain + "/" + launchdLabel

	return &unit{
		file: file,
		// AbandonProcessGroup: what a program started, like a dev server, goes on without the daemon.
		text: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>` + launchdLabel + `</string>
  <key>ProgramArguments</key>
  <array>` + command.String() + `
  </array>
  <key>EnvironmentVariables</key>
  <dict>` + vars.String() + `
  </dict>
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardOutPath</key><string>` + log + `</string>
  <key>StandardErrorPath</key><string>` + log + `</string>
</dict>
</plist>
`,
		beforeStart: [][]string{{"launchctl", "bootout", target}},
		start:       [][]string{{"launchctl", "bootstrap", domain, file}},
		stop:        [][]string{{"launchctl", "bootout", target}},
		restart:     [][]string{{"launchctl", "kickstart", "-k", target}},
		inspect:     []string{"launchctl", "print", target},
		isRunning:   func(output string) bool { return strings.Contains(output, "state = running") },
	}
}
