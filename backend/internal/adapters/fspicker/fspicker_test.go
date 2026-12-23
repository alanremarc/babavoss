// Unit tests for local home discovery, directory browsing/completion, and native OS folder picker.
package fspicker

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func mustMkdirAll(t *testing.T, p string) {
	t.Helper()
	if err := os.MkdirAll(p, 0o755); err != nil {
		t.Fatalf("MkdirAll(%q): %v", p, err)
	}
}

func mustWriteFile(t *testing.T, p, content string) {
	t.Helper()
	mustMkdirAll(t, filepath.Dir(p))
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatalf("WriteFile(%q): %v", p, err)
	}
}

func TestDiscoverLocalHomes(t *testing.T) {
	fakeHome := t.TempDir()
	workDir := filepath.Join(fakeHome, "Work")
	repoA := filepath.Join(workDir, "alpha")
	repoB := filepath.Join(workDir, "beta-baba")
	worktreesRoot := filepath.Join(fakeHome, ".t3", "worktrees", "alpha")
	wtDir := filepath.Join(worktreesRoot, "feat-ui")
	hashedWtDir := filepath.Join(worktreesRoot, "t3-a1b2c3d4")
	fakeGitDir := filepath.Join(repoA, ".git", "worktrees", "feat-ui")
	fakeHashedGitDir := filepath.Join(repoA, ".git", "worktrees", "t3-a1b2c3d4")

	mustWriteFile(t, filepath.Join(repoA, ".git", "HEAD"), "ref: refs/heads/main\n")

	mustWriteFile(t, filepath.Join(repoB, ".git", "HEAD"), "ref: refs/heads/develop\n")
	mustWriteFile(t, filepath.Join(repoB, ".agents", "skills", "imagine", "SKILL.md"), "# Imagine\n")
	mustWriteFile(t, filepath.Join(repoB, ".agents", "skills", "imagine", "blueprint.json"), "{}\n")

	mustWriteFile(t, filepath.Join(fakeGitDir, "HEAD"), "ref: refs/heads/t3/feat-ui\n")
	mustWriteFile(t, filepath.Join(wtDir, ".git"), "gitdir: "+fakeGitDir+"\n")

	// Hashed T3 worktree gets friendly "<parentName> (worktree)" name + detached HEAD short SHA.
	mustWriteFile(t, filepath.Join(fakeHashedGitDir, "HEAD"), "0123456789abcdef0123456789abcdef01234567\n")
	mustWriteFile(t, filepath.Join(hashedWtDir, ".git"), "gitdir: "+fakeHashedGitDir+"\n")

	// Ignored directory inside node_modules.
	mustMkdirAll(t, filepath.Join(workDir, "node_modules", "ignored-repo", ".git"))

	res := DiscoverLocalHomes(Options{
		UserHomeDir: fakeHome,
		Platform:    "linux",
		HasBinary:   func(b string) bool { return b == "zenity" },
	})

	if res.UserHomeDir != fakeHome {
		t.Fatalf("expected userHomeDir %q, got %q", fakeHome, res.UserHomeDir)
	}
	if !res.NativePickerSupported {
		t.Fatal("expected nativePickerSupported true")
	}

	names := make([]string, len(res.Homes))
	for i, p := range res.Homes {
		names[i] = p.Name
	}
	for _, want := range []string{"beta-baba", "alpha", "feat-ui", "alpha (worktree)"} {
		if !slices.Contains(names, want) {
			t.Errorf("expected discovered homes %v to contain %q", names, want)
		}
	}
	if slices.Contains(names, "ignored-repo") {
		t.Errorf("expected ignored-repo to be skipped, got %v", names)
	}

	// Repo with babas ranks first.
	if len(res.Homes) == 0 || res.Homes[0].Name != "beta-baba" {
		t.Fatalf("expected beta-baba first, got %+v", res.Homes)
	}
	top := res.Homes[0]
	if top.BabaCount != 1 || top.SkillCount != 1 || top.Branch != "develop" || top.DisplayPath != "~/Work/beta-baba" {
		t.Fatalf("unexpected top home metadata: %+v", top)
	}

	var wt, hashedWt *contracts.FsDirectoryEntry
	for i := range res.Homes {
		if res.Homes[i].Name == "feat-ui" {
			wt = &res.Homes[i]
		}
		if res.Homes[i].Name == "alpha (worktree)" {
			hashedWt = &res.Homes[i]
		}
	}
	if wt == nil || !wt.IsGit || !wt.IsWorktree || wt.Branch != "t3/feat-ui" {
		t.Fatalf("unexpected worktree entry: %+v", wt)
	}
	if hashedWt == nil || !hashedWt.IsGit || !hashedWt.IsWorktree || hashedWt.Branch != "0123456" {
		t.Fatalf("unexpected hashed worktree entry: %+v", hashedWt)
	}

	// Empty discovery must serialize homes as [] rather than null.
	emptyRes := DiscoverLocalHomes(Options{
		UserHomeDir: t.TempDir(),
		ScanRoots:   []string{},
		Platform:    "windows",
	})
	raw, err := json.Marshal(emptyRes)
	if err != nil {
		t.Fatalf("marshal empty DiscoverResponse: %v", err)
	}
	if !strings.Contains(string(raw), `"homes":[]`) {
		t.Fatalf("expected non-nil empty homes slice in JSON, got %s", string(raw))
	}
}

func TestBrowseDirectory(t *testing.T) {
	fakeHome := t.TempDir()
	workDir := filepath.Join(fakeHome, "Work")
	mustWriteFile(t, filepath.Join(workDir, "zzz-repo", ".git", "HEAD"), "ref: refs/heads/main\n")
	mustMkdirAll(t, filepath.Join(workDir, "aaa-plain"))
	mustMkdirAll(t, filepath.Join(workDir, "babavoss"))
	mustMkdirAll(t, filepath.Join(workDir, ".hidden-dir"))

	if got := files.ExpandUser("~/Work", fakeHome); got != workDir {
		t.Fatalf("ExpandUserPath(~/Work) = %q, want %q", got, workDir)
	}
	if got := files.ExpandUser("~", fakeHome); got != fakeHome {
		t.Fatalf("ExpandUserPath(~) = %q, want %q", got, fakeHome)
	}
	if got := core.ShortenHomePath(workDir, fakeHome); got != "~/Work" {
		t.Fatalf("ShortenHomePath = %q, want ~/Work", got)
	}
	if got := core.ShortenHomePath(fakeHome, fakeHome); got != "~" {
		t.Fatalf("ShortenHomePath(userHome) = %q, want ~", got)
	}

	// Full directory listing: git repo sorts ahead of plain folder despite alphabetical name.
	full := BrowseDirectory("~/Work", Options{UserHomeDir: fakeHome})
	if !full.Exists || full.DisplayDir != "~/Work" {
		t.Fatalf("unexpected full browse result: %+v", full)
	}
	if full.ParentDir == nil || *full.ParentDir != fakeHome {
		t.Fatalf("expected parentDir %q, got %v", fakeHome, full.ParentDir)
	}
	if len(full.Entries) == 0 || full.Entries[0].Name != "zzz-repo" || !full.Entries[0].IsGit {
		t.Fatalf("expected git repo sorted first, got %+v", full.Entries)
	}
	for _, e := range full.Entries {
		if e.Name == ".hidden-dir" {
			t.Fatal("expected hidden dirs excluded without leading dot prefix")
		}
	}

	// Prefix completion on partial folder name.
	partial := BrowseDirectory("~/Work/ba", Options{UserHomeDir: fakeHome})
	if !partial.Exists || partial.Prefix != "ba" {
		t.Fatalf("unexpected partial browse result: %+v", partial)
	}
	if len(partial.Entries) != 1 || partial.Entries[0].Name != "babavoss" {
		t.Fatalf("expected only babavoss for prefix ba, got %+v", partial.Entries)
	}

	// Leading dot prefix reveals hidden dirs.
	hidden := BrowseDirectory("~/Work/.hi", Options{UserHomeDir: fakeHome})
	if len(hidden.Entries) != 1 || hidden.Entries[0].Name != ".hidden-dir" {
		t.Fatalf("expected .hidden-dir for dot prefix, got %+v", hidden.Entries)
	}

	// Non-existent ancestor serializes entries as [] (never null).
	missing := BrowseDirectory("~/DoesNotExist/sub", Options{UserHomeDir: fakeHome})
	if missing.Exists || len(missing.Entries) != 0 {
		t.Fatalf("unexpected missing browse result: %+v", missing)
	}
	rawMissing, err := json.Marshal(missing)
	if err != nil {
		t.Fatalf("marshal missing BrowseResponse: %v", err)
	}
	if !strings.Contains(string(rawMissing), `"entries":[]`) {
		t.Fatalf("expected empty JSON array for entries, got %s", string(rawMissing))
	}

	// Root directory serializes parentDir: null.
	rootBrowse := BrowseDirectory("/", Options{UserHomeDir: fakeHome})
	if rootBrowse.ParentDir != nil {
		t.Fatalf("expected nil parentDir for /, got %v", *rootBrowse.ParentDir)
	}
	rawRoot, err := json.Marshal(rootBrowse)
	if err != nil {
		t.Fatalf("marshal root BrowseResponse: %v", err)
	}
	if !strings.Contains(string(rawRoot), `"parentDir":null`) {
		t.Fatalf("expected parentDir:null for /, got %s", string(rawRoot))
	}
}

func TestPickNativeFolderAndSupportCheck(t *testing.T) {
	if !nativePickerSupported(Options{Platform: "linux", HasBinary: func(b string) bool { return b == "zenity" }}) {
		t.Fatal("expected zenity supported on linux")
	}
	if !nativePickerSupported(Options{Platform: "linux", HasBinary: func(b string) bool { return b == "kdialog" }}) {
		t.Fatal("expected kdialog supported on linux")
	}
	if !nativePickerSupported(Options{Platform: "darwin", HasBinary: func(b string) bool { return b == "osascript" }}) {
		t.Fatal("expected osascript supported on darwin")
	}
	if nativePickerSupported(Options{Platform: "windows", HasBinary: func(string) bool { return true }}) {
		t.Fatal("expected unsupported on windows")
	}

	// Linux zenity success.
	linuxOk := PickNativeFolder(context.Background(), "/tmp", Options{
		Platform:  "linux",
		HasBinary: func(b string) bool { return b == "zenity" },
		RunNative: func(_ context.Context, cmd []string) (contracts.ExecResult, error) {
			if cmd[0] != "zenity" {
				t.Fatalf("expected zenity command, got %v", cmd)
			}
			return contracts.ExecResult{ExitCode: 0, Stdout: "/tmp/chosen-repo\n"}, nil
		},
	})
	if !linuxOk.OK || !linuxOk.Supported || linuxOk.Cancelled || linuxOk.Path != "/tmp/chosen-repo" {
		t.Fatalf("unexpected zenity pick result: %+v", linuxOk)
	}

	// Linux zenity cancellation.
	cancelled := PickNativeFolder(context.Background(), "/tmp", Options{
		Platform:  "linux",
		HasBinary: func(b string) bool { return b == "zenity" },
		RunNative: func(_ context.Context, _ []string) (contracts.ExecResult, error) {
			return contracts.ExecResult{ExitCode: 1}, nil
		},
	})
	if !cancelled.OK || !cancelled.Supported || !cancelled.Cancelled || cancelled.Path != "" {
		t.Fatalf("unexpected cancelled pick result: %+v", cancelled)
	}

	// Linux kdialog success.
	kdialogOk := PickNativeFolder(context.Background(), "/tmp", Options{
		Platform:  "linux",
		HasBinary: func(b string) bool { return b == "kdialog" },
		RunNative: func(_ context.Context, cmd []string) (contracts.ExecResult, error) {
			if cmd[0] != "kdialog" {
				t.Fatalf("expected kdialog command, got %v", cmd)
			}
			return contracts.ExecResult{ExitCode: 0, Stdout: "/tmp/kde-repo\n"}, nil
		},
	})
	if !kdialogOk.OK || !kdialogOk.Supported || kdialogOk.Path != "/tmp/kde-repo" {
		t.Fatalf("unexpected kdialog pick result: %+v", kdialogOk)
	}

	// macOS osascript success strips trailing slash.
	macOk := PickNativeFolder(context.Background(), "/tmp", Options{
		Platform:  "darwin",
		HasBinary: func(b string) bool { return b == "osascript" },
		RunNative: func(_ context.Context, cmd []string) (contracts.ExecResult, error) {
			if cmd[0] != "osascript" {
				t.Fatalf("expected osascript command, got %v", cmd)
			}
			return contracts.ExecResult{ExitCode: 0, Stdout: "/Users/dev/my-app/\n"}, nil
		},
	})
	if !macOk.OK || !macOk.Supported || macOk.Path != "/Users/dev/my-app" {
		t.Fatalf("unexpected osascript pick result: %+v", macOk)
	}

	// Unsupported platform.
	unsupported := PickNativeFolder(context.Background(), "/tmp", Options{
		Platform:  "linux",
		HasBinary: func(string) bool { return false },
	})
	if unsupported.OK || unsupported.Supported || unsupported.Message == "" {
		t.Fatalf("unexpected unsupported pick result: %+v", unsupported)
	}

	// Verify JSON serialization omits cancelled on ok pick and includes message on unsupported.
	rawOk, _ := json.Marshal(macOk)
	if strings.Contains(string(rawOk), "cancelled") || !strings.Contains(string(rawOk), `"path":"/Users/dev/my-app"`) {
		t.Fatalf("unexpected PickResponse JSON: %s", string(rawOk))
	}
	rawUnsupported, _ := json.Marshal(unsupported)
	if !strings.Contains(string(rawUnsupported), `"ok":false`) || !strings.Contains(string(rawUnsupported), `"supported":false`) || !strings.Contains(string(rawUnsupported), `"message":`) {
		t.Fatalf("unexpected unsupported PickResponse JSON: %s", string(rawUnsupported))
	}
}
