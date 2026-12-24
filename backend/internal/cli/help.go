// The text of `baba --help`.
package cli

import (
	"fmt"
	"io"
)

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `baba — opens, reads, and changes the babas of this computer

Usage:
  baba                                               Say where you are, which babas run, what can start here, and how to act
  baba new <tool or file> [--folder <dir>]           Start a baba from a tool of this folder, or from a firmware file
  baba fork <babaId> [gen]                           Start a new baba from the state of this one, or from its snapshot of this gen
  baba give <babaId> <file>                          Hand a baba another firmware file
  baba open [babaId]                                 Open Baba Studio in the browser, on this folder or on a baba
  baba list [--all]                                  List open babas, those of this folder first (add --all for every saved one)
  baba tools                                         List the tools this folder can start a baba from
  baba <babaId> [route] [--full]                     Read a baba: what changed since your last read
  baba <babaId> [route] <action> [k=v] --gen N       Run an action on the state you read at gen N
  baba -e "<expr>" -e "<expr>" [--gen N]             Read and act in several steps, one after another
  baba close <babaId>                                Save a baba and put it to sleep
  baba reload <babaId>                               Save a baba and start it again on the firmware at its path
  baba reset <babaId>                                Give a baba a clean state
  baba undo <babaId> [gen]                           Put back the newest snapshot of a baba, or the one of this gen
  baba snapshots <babaId>                            List what undo can put back and fork can start from
  baba rename <babaId> "<name>"                      Name a baba ("" brings back the name from its birth)
  baba avatar <babaId> [file.svg]                    Draw a baba a new avatar, or give it a square SVG
  baba diagnose [babaId]                             Report friction from the audit log
  baba <babaId|tool> journal "<what went wrong>"     Tell the author of any tool what misled you
  baba [babaId|tool] journal                         Read the journal of this folder, shared by its worktrees
  baba voss start|stop|status|restart [--port N]     Manage the running voss (add --foreground)
  baba service [status|install|remove]               Start the voss at every login, or stop doing so

A <babaId> may be the baba's address instead: its name, or voss/name (`+"`baba list`"+` shows it).

Flags:
  --all              Also list saved babas that are closed
  --gen <N>          The gen you read. An older one gets 409 and the changes since, and does not run
  --full             Read the whole view instead of what changed
  --json             Print the answer as JSON
  --data <dir>       Data folder (BABAVOSS_DATA, default ~/.babavoss)
  --port <N>         Port of the voss (BABAVOSS_PORT, default 7777, 0 for any free one)
  --folder <dir>     The folder a new baba points at (default: the current one)
  -v, --version      Print version
  -h, --help         Show this help`)
}
