// The text of `baba --help`.
package cli

import (
	"fmt"
	"io"
)

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `baba — opens, reads, and changes the babas of this computer

Usage:
  baba open                                          Open Baba Studio on this folder
  baba open <skill> [--id <babaId>]                  Create a baba, or wake the one with this babaId
  baba give <file> [--to <babaId>]                   Make a baba from a firmware file, or put the file into this baba
  baba list [--all]                                  List open babas, those of this folder first (add --all for every saved one)
  baba skills                                        List the firmware this folder can make a baba from
  baba <babaId> [route] [--full]                     Read a baba: what changed since your last read
  baba <babaId> [route] <action> [k=v] --gen N       Run an action on the state you read at gen N
  baba -e "<expr>" -e "<expr>" [--gen N]             Read and act in several steps, one after another
  baba close <babaId>                                Save a baba and put it to sleep
  baba reload <babaId>                               Save a baba and start it again from its blueprint's newest version
  baba reset <babaId>                                Give a baba a clean state
  baba undo <babaId> [gen]                           Put back the newest snapshot of a baba, or the one of this gen
  baba snapshots <babaId>                            List what undo can put back
  baba rename <babaId> "<name>"                      Name a baba ("" brings back the name from its birth)
  baba avatar <babaId> [file.svg]                    Draw a baba a new avatar, or give it a square SVG
  baba diagnose [babaId]                             Report friction from the audit log
  baba <babaId|skill> journal "<what went wrong>"    Tell the author of any skill what misled you
  baba [babaId|skill] journal                        Read the journal of this folder, shared by its worktrees
  baba voss start|stop|status|restart [--port N]     Manage the running voss (add --foreground)
  baba service [status|install|remove]               Start the voss at every login, or stop doing so

A <babaId> may be the baba's address instead: its name, or voss/name (`+"`baba list`"+` shows it).

Flags:
  --id <babaId>      The babaId to create or wake
  --to <babaId>      The baba that takes the firmware file
  --all              Also list saved babas that are closed
  --gen <N>          The gen you read. An older one gets 409 and the changes since, and does not run
  --full             Read the whole view instead of what changed
  --json             Print the answer as JSON
  --data <dir>       Data folder (BABAVOSS_DATA, default ~/.babavoss)
  --port <N>         Port of the voss (BABAVOSS_PORT, default 7777, 0 for any free one)
  --home <dir>       The folder a new baba points at (default: the current one)
  -v, --version      Print version
  -h, --help         Show this help`)
}
