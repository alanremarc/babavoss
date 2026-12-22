// Package service manages opt-in OS user services (systemd --user on Linux, launchd on macOS) for Baba Studio auto-boot.
package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

const (
	ServiceUnitName     = "babastudio.service"
	ServiceLaunchdLabel = "org.babavoss.babastudio"

	defaultInstallCommand = "baba service install"
	defaultRemoveCommand  = "baba service remove"
	defaultCommandTimeout = 15 * time.Second
)

// HostRunMode indicates whether the host daemon runs ephemerally or under an OS user service.
type HostRunMode string

const (
	RunModeEphemeral HostRunMode = "ephemeral"
	RunModeService   HostRunMode = "service"
)

// ManagerKind identifies the OS service supervisor.
type ManagerKind string

const (
	ManagerSystemd ManagerKind = "systemd"
	ManagerLaunchd ManagerKind = "launchd"
	ManagerNone    ManagerKind = "none"
)

// Status mirrors sdk/contracts/rpc.ts ServiceStatus JSON layout.
type Status struct {
	Supported      bool        `json:"supported"`
	Platform       string      `json:"platform"`
	Manager        ManagerKind `json:"manager"`
	Installed      bool        `json:"installed"`
	Active         bool        `json:"active"`
	UnitFile       string      `json:"unitFile,omitempty"`
	InstallCommand string      `json:"installCommand"`
	RemoveCommand  string      `json:"removeCommand"`
}

// ActionResult mirrors sdk/contracts/rpc.ts ApiServiceActionResponse JSON layout.
type ActionResult struct {
	OK         bool   `json:"ok"`
	Action     string `json:"action"`
	UnitFile   string `json:"unitFile,omitempty"`
	HandingOff *bool  `json:"handingOff,omitempty"`
	Service    Status `json:"service"`
	Message    string `json:"message,omitempty"`
}

// CommandResult captures exit status and output from a service manager CLI invocation.
type CommandResult struct {
	Status int
	Stdout string
	Stderr string
}

// CommandRunner executes a service manager command (systemctl/launchctl).
type CommandRunner func(argv []string) CommandResult

// UnitSpec describes the generated OS service unit file and lifecycle commands.
type UnitSpec struct {
	Platform string
	Manager  ManagerKind
	File     string
	Text     string
	Start    [][]string
	// startsAt is the first Start command that needs the running daemon gone.
	startsAt int
	Stop     [][]string
	Restart  [][]string
	IsActive []string
}

// Options configures service unit generation and OsHostServiceManager execution.
type Options struct {
	Platform    string
	Home        string
	UID         int
	Executable  string
	Args        []string
	SurfaceHome string
	Port        int
	ProjectDir  string
	Env         map[string]string
	Run         CommandRunner
	BeforeStart func() error
}

// DetectRunMode returns whether the host is running under an OS service or ephemerally.
// Pass a non-nil env map for hermetic testing; pass nil to inspect the current process environment.
func DetectRunMode(env map[string]string) HostRunMode {
	lookup := func(key string) string {
		if env != nil {
			return env[key]
		}
		return os.Getenv(key)
	}

	switch strings.ToLower(strings.TrimSpace(lookup("BABAVOSS_HOST_MODE"))) {
	case string(RunModeService):
		return RunModeService
	case string(RunModeEphemeral):
		return RunModeEphemeral
	}

	if lookup("SURFACE_SERVICE") == "1" {
		return RunModeService
	}

	return RunModeEphemeral
}

// IsRunningAsService reports whether the environment indicates OS service execution.
func IsRunningAsService(env map[string]string) bool {
	return DetectRunMode(env) == RunModeService
}

var systemdReplacer = strings.NewReplacer(
	`\`, `\\`,
	`"`, `\"`,
	`%`, `%%`,
	`$`, `$$`,
)

func systemdWord(text string) string {
	return `"` + systemdReplacer.Replace(text) + `"`
}

var xmlReplacer = strings.NewReplacer(
	"&", "&#38;",
	"<", "&#60;",
	">", "&#62;",
)

func escapeXML(text string) string {
	return xmlReplacer.Replace(text)
}

type envPair struct {
	key   string
	value string
}

func envLookup(env map[string]string, key string) string {
	if env != nil {
		return env[key]
	}
	return os.Getenv(key)
}

func resolveAbsPath(p string) string {
	if p == "" {
		return ""
	}
	if abs, err := filepath.Abs(p); err == nil {
		return abs
	}
	return filepath.Clean(p)
}

func serviceEnvPairs(opts Options, absSurfaceHome string) []envPair {
	pairs := []envPair{
		{key: "SURFACE_SERVICE", value: "1"},
		{key: "BABAVOSS_HOST_MODE", value: string(RunModeService)},
		{key: "BABAVOSS_HOME", value: absSurfaceHome},
		{key: "BABAVOSS_PORT", value: strconv.Itoa(opts.Port)},
		{key: "SURFACE_HOME", value: absSurfaceHome},
		{key: "SURFACE_PORT", value: strconv.Itoa(opts.Port)},
	}
	if pathVal := envLookup(opts.Env, "PATH"); pathVal != "" {
		pairs = append(pairs, envPair{key: "PATH", value: pathVal})
	}
	return pairs
}

// BuildServiceUnit constructs the systemd or launchd unit spec for the configured platform.
// Returns nil on unsupported platforms (e.g., windows).
func BuildServiceUnit(opts Options) *UnitSpec {
	platform := opts.Platform
	if platform == "" {
		platform = runtime.GOOS
	}

	home := opts.Home
	if home == "" {
		if h, err := os.UserHomeDir(); err == nil {
			home = h
		}
	}

	executable := opts.Executable
	if executable == "" {
		if exe, err := os.Executable(); err == nil {
			executable = exe
		} else {
			executable = "babavoss"
		}
	}

	absSurfaceHome := resolveAbsPath(opts.SurfaceHome)
	logFile := filepath.Join(absSurfaceHome, "runtime", "logs", "daemon.log")

	argv := make([]string, 0, 1+len(opts.Args)+4)
	argv = append(argv, executable)
	argv = append(argv, opts.Args...)
	argv = append(argv, "--home", absSurfaceHome, "--port", strconv.Itoa(opts.Port))

	vars := serviceEnvPairs(opts, absSurfaceHome)

	switch platform {
	case "linux":
		var xdgConfig string
		if opts.Env != nil {
			xdgConfig = opts.Env["XDG_CONFIG_HOME"]
		} else if opts.Home == "" {
			xdgConfig = os.Getenv("XDG_CONFIG_HOME")
		}
		if xdgConfig == "" {
			xdgConfig = filepath.Join(home, ".config")
		}
		file := filepath.Join(xdgConfig, "systemd", "user", ServiceUnitName)

		quotedArgs := make([]string, len(argv))
		for i, a := range argv {
			quotedArgs[i] = systemdWord(a)
		}

		lines := []string{
			"[Unit]",
			"Description=Baba Studio host daemon for Agent Skill tasks",
			"After=network.target",
			"",
			"[Service]",
			"ExecStart=" + strings.Join(quotedArgs, " "),
		}
		for _, kv := range vars {
			lines = append(lines, "Environment="+systemdWord(kv.key+"="+kv.value))
		}
		lines = append(lines,
			"StandardOutput=append:"+logFile,
			"StandardError=append:"+logFile,
			"Restart=on-failure",
			"RestartSec=1",
			// Only the daemon stops with the service. What a task started, like a dev server, goes on.
			"KillMode=process",
			"",
			"[Install]",
			"WantedBy=default.target",
			"",
		)

		return &UnitSpec{
			Platform: "linux",
			Manager:  ManagerSystemd,
			File:     file,
			Text:     strings.Join(lines, "\n"),
			Start: [][]string{
				{"systemctl", "--user", "daemon-reload"},
				{"systemctl", "--user", "enable", ServiceUnitName},
				{"systemctl", "--user", "restart", ServiceUnitName},
			},
			startsAt: 1,
			Stop: [][]string{
				{"systemctl", "--user", "disable", "--now", ServiceUnitName},
				{"systemctl", "--user", "daemon-reload"},
			},
			Restart:  [][]string{{"systemctl", "--user", "restart", ServiceUnitName}},
			IsActive: []string{"systemctl", "--user", "is-active", ServiceUnitName},
		}

	case "darwin":
		file := filepath.Join(home, "Library", "LaunchAgents", ServiceLaunchdLabel+".plist")
		uid := opts.UID
		if uid <= 0 {
			uid = os.Getuid()
		}
		domain := fmt.Sprintf("gui/%d", uid)

		var argXML strings.Builder
		for _, v := range argv {
			argXML.WriteString("<string>")
			argXML.WriteString(escapeXML(v))
			argXML.WriteString("</string>")
		}

		var envXML strings.Builder
		for _, kv := range vars {
			envXML.WriteString("<key>")
			envXML.WriteString(escapeXML(kv.key))
			envXML.WriteString("</key><string>")
			envXML.WriteString(escapeXML(kv.value))
			envXML.WriteString("</string>")
		}

		lines := []string{
			`<?xml version="1.0" encoding="UTF-8"?>`,
			`<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
			`<plist version="1.0">`,
			`<dict>`,
			fmt.Sprintf("  <key>Label</key><string>%s</string>", ServiceLaunchdLabel),
			fmt.Sprintf("  <key>ProgramArguments</key><array>%s</array>", argXML.String()),
			fmt.Sprintf("  <key>EnvironmentVariables</key><dict>%s</dict>", envXML.String()),
			`  <key>RunAtLoad</key><true/>`,
			`  <key>AbandonProcessGroup</key><true/>`,
			`  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>`,
			fmt.Sprintf("  <key>StandardOutPath</key><string>%s</string>", escapeXML(logFile)),
			fmt.Sprintf("  <key>StandardErrorPath</key><string>%s</string>", escapeXML(logFile)),
			`</dict>`,
			`</plist>`,
			"",
		}

		return &UnitSpec{
			Platform: "darwin",
			Manager:  ManagerLaunchd,
			File:     file,
			Text:     strings.Join(lines, "\n"),
			Start:    [][]string{{"launchctl", "bootstrap", domain, file}},
			Stop:     [][]string{{"launchctl", "bootout", domain + "/" + ServiceLaunchdLabel}},
			Restart:  [][]string{{"launchctl", "kickstart", "-k", domain + "/" + ServiceLaunchdLabel}},
			IsActive: []string{"launchctl", "print", domain + "/" + ServiceLaunchdLabel},
		}

	default:
		return nil
	}
}

func defaultCommandRunner(argv []string) CommandResult {
	if len(argv) == 0 {
		return CommandResult{Status: 1, Stderr: "empty command"}
	}

	ctx, cancel := context.WithTimeout(context.Background(), defaultCommandTimeout)
	defer cancel()

	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err == nil {
		return CommandResult{
			Status: 0,
			Stdout: stdout.String(),
			Stderr: stderr.String(),
		}
	}

	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return CommandResult{
			Status: exitErr.ExitCode(),
			Stdout: stdout.String(),
			Stderr: stderr.String(),
		}
	}

	errMsg := stderr.String()
	if errMsg == "" {
		errMsg = err.Error()
	}
	return CommandResult{
		Status: 1,
		Stdout: stdout.String(),
		Stderr: errMsg,
	}
}

// OsHostServiceManager installs, inspects, removes, and restarts the OS user service.
type OsHostServiceManager struct {
	opts Options
	run  CommandRunner
}

// NewManager creates an OsHostServiceManager with the provided options.
func NewManager(opts Options) *OsHostServiceManager {
	runner := opts.Run
	if runner == nil {
		runner = defaultCommandRunner
	}
	return &OsHostServiceManager{
		opts: opts,
		run:  runner,
	}
}

func (m *OsHostServiceManager) spec() *UnitSpec {
	return BuildServiceUnit(m.opts)
}

// Inspect checks whether the OS user service is supported, installed, and active.
func (m *OsHostServiceManager) Inspect() Status {
	spec := m.spec()
	if spec == nil {
		return Status{
			Supported:      false,
			Platform:       "unsupported",
			Manager:        ManagerNone,
			Installed:      false,
			Active:         false,
			InstallCommand: defaultInstallCommand,
			RemoveCommand:  defaultRemoveCommand,
		}
	}

	_, err := os.Stat(spec.File)
	installed := err == nil
	active := false

	if installed {
		check := m.run(spec.IsActive)
		active = check.Status == 0
	}

	return Status{
		Supported:      true,
		Platform:       spec.Platform,
		Manager:        spec.Manager,
		Installed:      installed,
		Active:         active,
		UnitFile:       spec.File,
		InstallCommand: defaultInstallCommand,
		RemoveCommand:  defaultRemoveCommand,
	}
}

// Install writes the OS service unit file and enables/starts it.
func (m *OsHostServiceManager) Install() (ActionResult, error) {
	spec := m.spec()
	if spec == nil {
		return ActionResult{}, errors.New("auto-start user services are only supported on Linux (systemd) and macOS (launchd)")
	}

	if m.opts.Port <= 0 {
		return ActionResult{}, errors.New("cannot install auto-start service on an ephemeral port (0); specify a fixed port such as 7777")
	}

	if err := os.MkdirAll(filepath.Dir(spec.File), 0o755); err != nil {
		return ActionResult{}, err
	}
	if absHome := resolveAbsPath(m.opts.SurfaceHome); absHome != "" {
		if err := os.MkdirAll(filepath.Join(absHome, "runtime", "logs"), 0o755); err != nil {
			return ActionResult{}, err
		}
	}
	if err := os.WriteFile(spec.File, []byte(spec.Text), 0o644); err != nil {
		return ActionResult{}, err
	}

	if spec.Platform == "darwin" {
		for _, argv := range spec.Stop {
			m.run(argv)
		}
	}

	for i, argv := range spec.Start {
		// systemd reloads before the running daemon is told to stop, so that stop already follows the new unit.
		if i == spec.startsAt && m.opts.BeforeStart != nil {
			if err := m.opts.BeforeStart(); err != nil {
				return ActionResult{}, err
			}
		}
		res := m.run(argv)
		if res.Status != 0 {
			detail := strings.TrimSpace(res.Stderr)
			if detail == "" {
				detail = fmt.Sprintf("exit %d", res.Status)
			}
			return ActionResult{}, fmt.Errorf("%s failed: %s", strings.Join(argv, " "), detail)
		}
	}

	status := m.Inspect()
	return ActionResult{
		OK:       true,
		Action:   "install",
		UnitFile: spec.File,
		Service:  status,
	}, nil
}

// Remove disables/stops the OS service and deletes the unit file.
func (m *OsHostServiceManager) Remove() (ActionResult, error) {
	spec := m.spec()
	if spec == nil {
		return ActionResult{}, errors.New("auto-start user services are only supported on Linux (systemd) and macOS (launchd)")
	}

	for _, argv := range spec.Stop {
		m.run(argv)
	}

	if err := os.Remove(spec.File); err != nil && !errors.Is(err, os.ErrNotExist) {
		return ActionResult{}, err
	}

	status := m.Inspect()
	return ActionResult{
		OK:       true,
		Action:   "remove",
		UnitFile: spec.File,
		Service:  status,
	}, nil
}

// Restart restarts an installed OS service.
func (m *OsHostServiceManager) Restart() error {
	spec := m.spec()
	if spec == nil {
		return errors.New("no OS service configured on this platform")
	}

	for _, argv := range spec.Restart {
		res := m.run(argv)
		if res.Status != 0 {
			detail := strings.TrimSpace(res.Stderr)
			if detail == "" {
				detail = fmt.Sprintf("exit %d", res.Status)
			}
			return fmt.Errorf("%s failed: %s", strings.Join(argv, " "), detail)
		}
	}

	return nil
}
