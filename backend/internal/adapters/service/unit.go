// The unit file of the service, and the commands of the system that start, stop, and ask for it.
package service

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	unitName     = "babavoss.service"
	launchdLabel = "org.babavoss.voss"
)

// unitSpec describes the generated OS service unit file and lifecycle commands.
type unitSpec struct {
	Platform string
	Manager  contracts.ServiceManagerKind
	File     string
	Text     string
	Start    [][]string
	// startsAt is the first Start command that needs the running voss gone.
	startsAt int
	Stop     [][]string
	Restart  [][]string
	IsActive []string
}

// DetectRunMode says how the voss runs.
// Pass a non-nil env map for hermetic testing; pass nil to inspect the current process environment.
func DetectRunMode(env map[string]string) contracts.VossRunMode {
	if strings.EqualFold(strings.TrimSpace(envLookup(env, "BABAVOSS_MODE")), string(contracts.VossRunModeService)) {
		return contracts.VossRunModeService
	}

	return contracts.VossRunModeTemporary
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

type envPair struct{ key, value string }

func envLookup(env map[string]string, key string) string {
	if env != nil {
		return env[key]
	}
	return os.Getenv(key)
}

func serviceEnvPairs(opts Options, absDataDir string) []envPair {
	pairs := []envPair{
		{key: "BABAVOSS_MODE", value: string(contracts.VossRunModeService)},
		{key: "BABAVOSS_DATA", value: absDataDir},
		{key: "BABAVOSS_PORT", value: strconv.Itoa(opts.Port)},
	}
	if pathVal := envLookup(opts.Env, "PATH"); pathVal != "" {
		pairs = append(pairs, envPair{key: "PATH", value: pathVal})
	}
	return pairs
}

// buildUnit constructs the systemd or launchd unit spec for the configured platform.
// Returns nil on unsupported platforms (e.g., windows).
func buildUnit(opts Options) *unitSpec {
	platform := opts.Platform
	if platform == "" {
		platform = runtime.GOOS
	}

	userHome := opts.UserHome
	if userHome == "" {
		if h, err := os.UserHomeDir(); err == nil {
			userHome = h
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

	absDataDir := files.Abs(opts.DataDir)
	logFile := filepath.Join(absDataDir, "runtime", "voss.log")

	argv := make([]string, 0, 1+len(opts.Args)+4)
	argv = append(argv, executable)
	argv = append(argv, opts.Args...)
	argv = append(argv, "--data", absDataDir, "--port", strconv.Itoa(opts.Port))

	vars := serviceEnvPairs(opts, absDataDir)

	switch platform {
	case "linux":
		var xdgConfig string
		if opts.Env != nil {
			xdgConfig = opts.Env["XDG_CONFIG_HOME"]
		} else if opts.UserHome == "" {
			xdgConfig = os.Getenv("XDG_CONFIG_HOME")
		}
		if xdgConfig == "" {
			xdgConfig = filepath.Join(userHome, ".config")
		}
		file := filepath.Join(xdgConfig, "systemd", "user", unitName)

		quotedArgs := make([]string, len(argv))
		for i, a := range argv {
			quotedArgs[i] = systemdWord(a)
		}

		lines := []string{
			"[Unit]",
			"Description=voss, which runs the babas of this machine",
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
			// Only the voss stops with the service. What a baba started, like a dev server, goes on.
			"KillMode=process",
			"",
			"[Install]",
			"WantedBy=default.target",
			"",
		)

		return &unitSpec{
			Platform: "linux",
			Manager:  contracts.ServiceManagerSystemd,
			File:     file,
			Text:     strings.Join(lines, "\n"),
			Start: [][]string{
				{"systemctl", "--user", "daemon-reload"},
				{"systemctl", "--user", "enable", unitName},
				{"systemctl", "--user", "restart", unitName},
			},
			startsAt: 1,
			Stop: [][]string{
				{"systemctl", "--user", "disable", "--now", unitName},
				{"systemctl", "--user", "daemon-reload"},
			},
			Restart:  [][]string{{"systemctl", "--user", "restart", unitName}},
			IsActive: []string{"systemctl", "--user", "is-active", unitName},
		}

	case "darwin":
		file := filepath.Join(userHome, "Library", "LaunchAgents", launchdLabel+".plist")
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
			fmt.Sprintf("  <key>Label</key><string>%s</string>", launchdLabel),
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

		return &unitSpec{
			Platform: "darwin",
			Manager:  contracts.ServiceManagerLaunchd,
			File:     file,
			Text:     strings.Join(lines, "\n"),
			Start:    [][]string{{"launchctl", "bootstrap", domain, file}},
			Stop:     [][]string{{"launchctl", "bootout", domain + "/" + launchdLabel}},
			Restart:  [][]string{{"launchctl", "kickstart", "-k", domain + "/" + launchdLabel}},
			IsActive: []string{"launchctl", "print", domain + "/" + launchdLabel},
		}

	default:
		return nil
	}
}
