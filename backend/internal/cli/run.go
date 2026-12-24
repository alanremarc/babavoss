// The baba command: it reads its arguments, asks the voss over HTTP, and prints the answers.
package cli

import (
	"cmp"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// Deps is what the command needs from its process and from the machine.
type Deps struct {
	Stdout  io.Writer
	Stderr  io.Writer
	Version string

	// ResolveDataDir and ResolvePort choose between a flag, which wins, and what the environment sets.
	ResolveDataDir func(flag string) string
	ResolvePort    func(flag *int) int
	// ReadVossInfo returns nil when no voss wrote where it runs.
	ReadVossInfo      func(dataDir string) (*contracts.VossInfo, error)
	RemoveVossInfo    func(dataDir string) error
	NewServiceManager contracts.NewServiceManager
	ProcessAlive      func(pid int) bool
	// OpenBrowser shows a page in the person's browser.
	OpenBrowser       func(url string) error
	RunForegroundVoss func(ctx context.Context, dataDir, folder string, port *int) error
}

// exitWaiting means the operation has not finished: a host call waits for the person's answer.
const exitWaiting = 4

// session is one command on its way: what was asked, from which folder, and the voss that answers.
type session struct {
	Deps
	command
	dataDir string
	folder  string
	voss    *contracts.VossInfo
}

// Run executes the command with argv, without the name of the program, and returns the exit code.
func Run(ctx context.Context, argv []string, deps Deps) int {
	code, err := run(ctx, argv, deps)
	if err != nil {
		fmt.Fprintln(deps.Stderr, err.Error())
		return max(code, 1)
	}
	return code
}

func run(ctx context.Context, argv []string, deps Deps) (int, error) {
	cmd, err := parseArgs(argv)
	if err != nil {
		return 1, err
	}
	s := &session{Deps: deps, command: cmd}
	switch cmd.Kind {
	case commandHelp:
		printHelp(s.Stdout)
		return 0, nil
	case commandVersion:
		if s.Flags.JSON {
			return 0, writeJSON(s.Stdout, map[string]string{"version": s.Version})
		}
		fmt.Fprintf(s.Stdout, "baba %s\n", s.Version)
		return 0, nil
	}

	s.dataDir = deps.ResolveDataDir(cmd.Flags.DataDir)
	if s.folder, err = filepath.Abs(orCurrent(cmd.Flags.Folder)); err != nil {
		return 1, err
	}
	switch cmd.Kind {
	case commandService:
		return s.service(ctx)
	case commandVoss:
		return s.manageVoss(ctx)
	case commandOverview:
		return s.overview(ctx)
	}

	if s.voss, err = s.startVoss(ctx); err != nil {
		return 1, err
	}
	if err := s.findAddressed(ctx); err != nil {
		return 1, err
	}
	switch cmd.Kind {
	case commandTools:
		return s.tools(ctx)
	case commandList:
		return s.list(ctx)
	case commandOpen:
		if s.BabaID == "" {
			return s.openStudio(ctx)
		}
		return s.openBaba(ctx)
	case commandNew:
		return s.newBaba(ctx)
	case commandFork:
		return s.fork(ctx)
	case commandGive:
		return s.give(ctx)
	case commandClose:
		return s.closeBaba(ctx)
	case commandReload:
		return s.reload(ctx)
	case commandUndo:
		return s.undo(ctx)
	case commandSnapshots:
		return s.snapshots(ctx)
	case commandReset:
		return s.reset(ctx)
	case commandRename:
		return s.rename(ctx)
	case commandAvatar:
		return s.avatar(ctx)
	case commandDiagnose:
		return s.diagnose(ctx)
	case commandJournal:
		if s.Text == "" {
			return s.readJournal(ctx)
		}
		return s.writeJournal(ctx)
	case commandView:
		return s.view(ctx)
	case commandAct:
		return s.act(ctx)
	case commandBatch:
		return s.batch(ctx)
	default:
		return 1, fmt.Errorf("Unsupported command: %s", cmd.Kind)
	}
}

// orCurrent is the path a flag gives, where a blank one means the current folder.
func orCurrent(path string) string {
	if strings.TrimSpace(path) == "" {
		return "."
	}
	return path
}

// findAddressed puts a babaId in place of every address the command names, such as "foru" or "desk/foru".
func (s *session) findAddressed(ctx context.Context) error {
	id, err := s.babaAt(ctx, s.BabaID)
	if err != nil {
		return err
	}
	s.BabaID = id
	found := make(map[string]string, len(s.Steps))
	for i, step := range s.Steps {
		id, asked := found[step.BabaID]
		if !asked {
			if id, err = s.babaAt(ctx, step.BabaID); err != nil {
				return err
			}
			found[step.BabaID] = id
		}
		s.Steps[i].BabaID = id
	}
	return nil
}

// babaAt asks the voss which baba an address names. A single word that names none may be a tool,
// so it comes back as it is.
func (s *session) babaAt(ctx context.Context, target string) (string, error) {
	if strings.TrimSpace(target) == "" {
		return target, nil
	}
	query := url.Values{"target": {target}}
	res, _, err := fetch[contracts.ApiAddressResponse](ctx, s, http.MethodGet, "/__api/address?"+query.Encode(), nil, fmt.Sprintf("No baba at %q", target))
	if err != nil {
		return "", err
	}
	return cmp.Or(res.BabaID, target), nil
}
