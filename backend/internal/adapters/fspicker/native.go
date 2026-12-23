// Package fspicker helps a person choose the folder of a home: the folders worth offering, the ones along a path, and the system's own dialog.
package fspicker

import (
	"context"
	"fmt"
	"os/exec"
	"runtime"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/command"
	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// Options replaces what is otherwise taken from this machine: its folders, its system, and its programs.
type Options struct {
	UserHomeDir string
	ScanRoots   []string
	ExtraRoots  []string
	Platform    string
	RunNative   func(ctx context.Context, cmd []string) (contracts.ExecResult, error)
	HasBinary   func(name string) bool
}

// native resolves the system to pick on, and how to look for and run its programs.
func (o Options) native() Options {
	if o.Platform == "" {
		o.Platform = runtime.GOOS
	}
	if o.HasBinary == nil {
		o.HasBinary = func(name string) bool {
			_, err := exec.LookPath(name)
			return err == nil
		}
	}
	if o.RunNative == nil {
		o.RunNative = func(ctx context.Context, cmd []string) (contracts.ExecResult, error) {
			return command.Run(ctx, "", cmd[0], cmd[1:]...)
		}
	}
	return o
}

// nativePickerSupported reports whether a native OS folder picker binary is available.
func nativePickerSupported(opts Options) bool {
	opts = opts.native()
	switch opts.Platform {
	case "darwin":
		return opts.HasBinary("osascript")
	case "linux":
		return opts.HasBinary("zenity") || opts.HasBinary("kdialog")
	default:
		return false
	}
}

// PickNativeFolder opens the system's own dialog for choosing a folder. Any way it ends without a choice counts as cancelled.
func PickNativeFolder(ctx context.Context, startDir string, opts Options) contracts.ApiFsPickResponse {
	opts = opts.native()
	userHomeDir := resolveUserHomeDir(opts.UserHomeDir)

	initial := userHomeDir
	if strings.TrimSpace(startDir) != "" {
		initial = files.ExpandUser(startDir, userHomeDir)
	}

	if opts.Platform == "darwin" && opts.HasBinary("osascript") {
		escaped := strings.ReplaceAll(initial, `"`, `\"`)
		script := fmt.Sprintf(`POSIX path of (choose folder with prompt "Choose a home folder" default location POSIX file "%s")`, escaped)
		res, err := opts.RunNative(ctx, []string{"osascript", "-e", script})
		if err != nil || res.ExitCode != 0 {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimRight(strings.TrimSpace(res.Stdout), "/")
		if chosen == "" {
			chosen = "/"
		}
		return contracts.ApiFsPickResponse{OK: true, Supported: true, Path: chosen}
	}

	if opts.Platform == "linux" && opts.HasBinary("zenity") {
		filename := initial
		if !strings.HasSuffix(filename, "/") {
			filename += "/"
		}
		res, err := opts.RunNative(ctx, []string{
			"zenity",
			"--file-selection",
			"--directory",
			"--title=Choose a home folder",
			"--filename=" + filename,
		})
		if err != nil || res.ExitCode != 0 {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimSpace(res.Stdout)
		if chosen == "" {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		return contracts.ApiFsPickResponse{OK: true, Supported: true, Path: files.Abs(chosen)}
	}

	if opts.Platform == "linux" && opts.HasBinary("kdialog") {
		res, err := opts.RunNative(ctx, []string{
			"kdialog",
			"--getexistingdirectory",
			initial,
			"--title",
			"Choose a home folder",
		})
		if err != nil || res.ExitCode != 0 {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimSpace(res.Stdout)
		if chosen == "" {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		return contracts.ApiFsPickResponse{OK: true, Supported: true, Path: files.Abs(chosen)}
	}

	return contracts.ApiFsPickResponse{
		OK:        false,
		Supported: false,
		Message:   "No native OS folder picker (zenity, kdialog, or osascript) found on this machine.",
	}
}
