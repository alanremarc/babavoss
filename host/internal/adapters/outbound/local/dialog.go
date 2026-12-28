// Native approval prompt. Only the local desktop can select the grant lifetime.
package local

import (
	"context"
	"errors"
	"os/exec"
	"runtime"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Desktop struct{}

const question = "Allow this browser to access Voss?"
const appleScript = `on run args
 try
  set choice to display dialog (item 1 of args) with title "Voss" buttons {"Deny", "Allow once", "Always allow"} default button "Deny" cancel button "Deny"
  return button returned of choice
 on error number -128
  return "Deny"
 end try
end run`

func (Desktop) Decide(ctx context.Context, number string) (domain.Decision, error) {
	text := question + "\n\nMatch " + number + " in the browser. Approve only a request you started.\n\nAccess includes your views, connected resources and T3 conversations."
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "linux":
		cmd = exec.CommandContext(ctx, "zenity", "--question", "--title=Voss",
			"--no-markup", "--width=420", "--text="+text, "--default-cancel",
			"--ok-label=Allow once", "--cancel-label=Deny", "--extra-button=Always allow")
	case "darwin":
		cmd = exec.CommandContext(ctx, "osascript", "-e", appleScript, "--", text)
	default:
		return domain.Deny, errors.New("desktop approval unavailable")
	}
	out, err := cmd.Output()
	if ctx.Err() != nil {
		return domain.Deny, ctx.Err()
	}
	return decision(runtime.GOOS, strings.TrimSpace(string(out)), err)
}

func decision(platform, button string, err error) (domain.Decision, error) {
	var exit *exec.ExitError
	// Zenity returns the extra button's label on stdout and typically exits 1.
	if platform == "linux" && errors.As(err, &exit) && exit.ExitCode() == 1 {
		if button == "Always allow" {
			return domain.AlwaysAllow, nil
		}
		// GTK can write unrelated diagnostics even for an ordinary dismissal.
		if button == "" && !strings.Contains(strings.ToLower(string(exit.Stderr)), "open display") {
			return domain.Deny, nil
		}
	}
	if err == nil {
		switch button {
		case "Allow once":
			return domain.AllowOnce, nil
		case "Always allow":
			return domain.AlwaysAllow, nil
		case "Deny":
			return domain.Deny, nil
		case "":
			if platform == "linux" {
				return domain.AllowOnce, nil
			}
		}
	}
	return domain.Deny, errors.New("desktop approval unavailable")
}
