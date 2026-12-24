// `baba open`, `baba new`, `baba fork`, and `baba give`: Studio in the browser, a new baba, and other firmware for one there is.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type openStudioFolderJSON struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

type openStudioJSON struct {
	Folder           openStudioFolderJSON  `json:"folder"`
	StudioURL        string                `json:"studioUrl"`
	VossURL          string                `json:"vossUrl"`
	Mode             contracts.VossRunMode `json:"mode"`
	ServiceInstalled bool                  `json:"serviceInstalled"`
	ServiceSupported bool                  `json:"serviceSupported"`
	Opened           bool                  `json:"opened"` // whether a browser was told to show it
}

type openBabaJSON struct {
	contracts.ApiOpenBabaResponse
	Opened bool `json:"opened"`
}

func (s *session) openStudio(ctx context.Context) (int, error) {
	folder, _, err := fetch[contracts.ApiPlaceResponse](ctx, s, http.MethodGet, "/__api/place?path="+url.QueryEscape(s.folder), nil, "There is no folder at "+s.folder)
	if err != nil {
		return 1, err
	}
	status, _, err := fetch[contracts.ApiStatusResponse](ctx, s, http.MethodGet, "/__api/status", nil, "Failed to read voss status")
	if err != nil {
		return 1, err
	}

	vossURL := fmt.Sprintf("http://localhost:%d/", s.voss.Port)
	studioURL := vossURL + "?folder=" + strings.ReplaceAll(url.QueryEscape(folder.Path), "%2F", "/")
	serviceInstalled := status.Mode == contracts.VossRunModeService || status.Service.Installed

	noBrowser := s.OpenBrowser(studioURL)

	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, openStudioJSON{
			Folder:           openStudioFolderJSON{Name: folder.Name, Path: folder.Path},
			StudioURL:        studioURL,
			VossURL:          vossURL,
			Mode:             status.Mode,
			ServiceInstalled: serviceInstalled,
			ServiceSupported: status.Service.Supported,
			Opened:           noBrowser == nil,
		})
	}

	fmt.Fprintf(s.Stdout, "studio:  %s\n", studioURL)
	s.sayNoBrowser(noBrowser)
	fmt.Fprintf(s.Stdout, "folder:  %s (%s)\n", folder.Name, folder.Path)
	if serviceInstalled {
		fmt.Fprintf(s.Stdout, "voss:    installed (%s)\n", status.Service.Manager)
	} else {
		fmt.Fprintln(s.Stdout, "voss:    temporary (it does not start at login)")
		fmt.Fprintf(
			s.Stdout,
			"tip:     let the voss start at login from Settings, so it is always there on port %d\n",
			s.voss.Port,
		)
	}
	return 0, nil
}

// openBaba shows a baba in the browser, and wakes it for that.
func (s *session) openBaba(ctx context.Context) (int, error) {
	data, _, err := fetch[contracts.ApiOpenBabaResponse](ctx, s, http.MethodPost, "/__api/babas/"+url.PathEscape(s.BabaID)+"/open", nil, "Failed to open "+s.BabaID)
	if err != nil {
		return 1, err
	}
	noBrowser := s.OpenBrowser(data.StudioURL)
	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, openBabaJSON{data, noBrowser == nil})
	}
	s.showOpened(data)
	s.sayNoBrowser(noBrowser)
	return 0, nil
}

// sayNoBrowser says that somebody has to open the link by hand.
func (s *session) sayNoBrowser(err error) {
	if err != nil {
		fmt.Fprintf(s.Stdout, "note: no browser opened (%s). Give the person the link\n", err)
	}
}

// newBaba starts a baba from a tool by its name, or from a firmware file by its path.
func (s *session) newBaba(ctx context.Context) (int, error) {
	req := contracts.ApiNewBabaRequest{Tool: s.Text, Folder: s.folder}
	if isPath(s.Text) {
		file, err := filepath.Abs(s.Text)
		if err != nil {
			return 1, err
		}
		req.Tool, req.File = "", file
	}
	return ask(ctx, s, http.MethodPost, "/__api/babas", req, "Failed to start a baba from "+s.Text, s.showOpened)
}

// isPath tells a firmware file from the name of a tool.
func isPath(word string) bool {
	if strings.ContainsRune(word, filepath.Separator) || strings.HasSuffix(word, ".js") {
		return true
	}
	info, err := os.Stat(word)
	return err == nil && !info.IsDir()
}

func (s *session) fork(ctx context.Context) (int, error) {
	req := contracts.ApiForkBabaRequest{Gen: s.SnapshotGen}
	return change(ctx, s, "fork", req, "fork", s.showOpened)
}

func (s *session) give(ctx context.Context) (int, error) {
	file, err := filepath.Abs(s.Text)
	if err != nil {
		return 1, err
	}
	return change(ctx, s, "give", contracts.ApiGiveRequest{File: file}, "give "+file+" to", func(data contracts.ApiOpenBabaResponse) {
		s.showOpened(data)
		fmt.Fprintf(s.Stdout, "version: %s\n", data.Version)
	})
}

func (s *session) showOpened(data contracts.ApiOpenBabaResponse) {
	fmt.Fprintf(s.Stdout, "%s  %s  [%s]  gen=%d  %s\n", data.BabaID, data.Tool, data.Status, data.Gen, data.StudioURL)
	if data.Name != "" {
		fmt.Fprintf(s.Stdout, "name: %s\n", data.Name)
	}
	s.sayWaits(data.Waits)
}
