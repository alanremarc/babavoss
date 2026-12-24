// `baba open` and `baba give`: Studio on this folder, one baba of a skill, or one of a firmware file.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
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
}

func (s *session) openStudio(ctx context.Context) (int, error) {
	folder, _, err := fetch[contracts.ApiPlaceResponse](ctx, s, http.MethodGet, "/__api/place?path="+url.QueryEscape(s.homeDir), nil, "There is no folder at "+s.homeDir)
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

	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, openStudioJSON{
			Folder:           openStudioFolderJSON{Name: folder.Name, Path: folder.Path},
			StudioURL:        studioURL,
			VossURL:          vossURL,
			Mode:             status.Mode,
			ServiceInstalled: serviceInstalled,
			ServiceSupported: status.Service.Supported,
		})
	}

	fmt.Fprintf(s.Stdout, "studio:  %s\n", studioURL)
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

func (s *session) openSkill(ctx context.Context) (int, error) {
	req := contracts.ApiOpenBabaRequest{Skill: s.Skill, BabaID: s.Flags.ID, HomeDir: s.homeDir}
	return ask(ctx, s, http.MethodPost, "/__api/babas", req, "Failed to open "+s.Skill, s.showOpened)
}

func (s *session) give(ctx context.Context) (int, error) {
	file, err := filepath.Abs(s.Text)
	if err != nil {
		return 1, err
	}
	req := contracts.ApiGiveRequest{File: file, To: s.BabaID, HomeDir: s.homeDir}
	return ask(ctx, s, http.MethodPost, "/__api/give", req, "Failed to give "+file, func(data contracts.ApiGiveResponse) {
		s.showOpened(data.ApiOpenBabaResponse)
		fmt.Fprintf(s.Stdout, "version: %s\n", data.Version)
	})
}

func (s *session) showOpened(data contracts.ApiOpenBabaResponse) {
	fmt.Fprintf(s.Stdout, "%s  %s  [%s]  gen=%d  %s\n", data.BabaID, data.Skill, data.Status, data.Gen, data.StudioURL)
	if data.Name != "" {
		fmt.Fprintf(s.Stdout, "name: %s\n", data.Name)
	}
	s.sayWaits(data.Waits)
}
