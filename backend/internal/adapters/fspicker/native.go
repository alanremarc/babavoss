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

// Picker offers the folders of this machine. A field that is set replaces the machine's own folders, system, or programs.
type Picker struct {
	UserHomeDir string
	ScanRoots   []string
	Platform    string
	RunNative   func(ctx context.Context, cmd []string) (contracts.ExecResult, error)
	HasBinary   func(name string) bool
}

var _ contracts.FolderPicker = Picker{}

// native resolves the system to pick on, and how to look for and run its programs.
func (p Picker) native() Picker {
	if p.Platform == "" {
		p.Platform = runtime.GOOS
	}
	if p.HasBinary == nil {
		p.HasBinary = func(name string) bool {
			_, err := exec.LookPath(name)
			return err == nil
		}
	}
	if p.RunNative == nil {
		p.RunNative = func(ctx context.Context, cmd []string) (contracts.ExecResult, error) {
			return command.Run(ctx, "", cmd[0], cmd[1:]...)
		}
	}
	return p
}

// nativeSupported reports whether a native OS folder picker binary is available.
func (p Picker) nativeSupported() bool {
	p = p.native()
	switch p.Platform {
	case "darwin":
		return p.HasBinary("osascript")
	case "linux":
		return p.HasBinary("zenity") || p.HasBinary("kdialog")
	default:
		return false
	}
}

// Pick opens the system's own dialog for choosing a folder. Any way it ends without a choice counts as cancelled.
func (p Picker) Pick(ctx context.Context, startDir string) contracts.ApiFsPickResponse {
	p = p.native()
	userHomeDir := resolveUserHomeDir(p.UserHomeDir)

	initial := userHomeDir
	if strings.TrimSpace(startDir) != "" {
		initial = files.ExpandUser(startDir, userHomeDir)
	}

	if p.Platform == "darwin" && p.HasBinary("osascript") {
		escaped := strings.ReplaceAll(initial, `"`, `\"`)
		script := fmt.Sprintf(`POSIX path of (choose folder with prompt "Choose a home folder" default location POSIX file "%s")`, escaped)
		res, err := p.RunNative(ctx, []string{"osascript", "-e", script})
		if err != nil || res.ExitCode != 0 {
			return contracts.ApiFsPickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimRight(strings.TrimSpace(res.Stdout), "/")
		if chosen == "" {
			chosen = "/"
		}
		return contracts.ApiFsPickResponse{OK: true, Supported: true, Path: chosen}
	}

	if p.Platform == "linux" && p.HasBinary("zenity") {
		filename := initial
		if !strings.HasSuffix(filename, "/") {
			filename += "/"
		}
		res, err := p.RunNative(ctx, []string{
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

	if p.Platform == "linux" && p.HasBinary("kdialog") {
		res, err := p.RunNative(ctx, []string{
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
