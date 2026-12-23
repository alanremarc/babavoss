// `baba open` and `baba give`: Studio on this home, one baba of a skill, or one of a firmware file.
package cli

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type openStudioHomeJSON struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type openStudioJSON struct {
	Home             openStudioHomeJSON    `json:"home"`
	StudioURL        string                `json:"studioUrl"`
	VossURL          string                `json:"vossUrl"`
	Mode             contracts.VossRunMode `json:"mode"`
	ServiceInstalled bool                  `json:"serviceInstalled"`
	ServiceSupported bool                  `json:"serviceSupported"`
}

func (s *session) openStudio(ctx context.Context) (int, error) {
	var home contracts.ApiHomeSummary
	var status contracts.ApiStatusResponse
	var homeErr, statusErr error
	var both sync.WaitGroup
	both.Go(func() {
		home, _, homeErr = fetch[contracts.ApiHomeSummary](ctx, s, http.MethodPost, "/__api/homes", contracts.ApiAddHomeRequest{Path: s.homeDir}, "Failed to add home "+s.homeDir)
	})
	both.Go(func() {
		status, _, statusErr = fetch[contracts.ApiStatusResponse](ctx, s, http.MethodGet, "/__api/status", nil, "Failed to read voss status")
	})
	both.Wait()
	if err := cmp.Or(homeErr, statusErr); err != nil {
		return 1, err
	}

	studioURL := fmt.Sprintf("http://localhost:%d/%s", s.voss.Port, url.PathEscape(home.Slug))
	vossURL := fmt.Sprintf("http://localhost:%d/", s.voss.Port)
	serviceInstalled := status.Mode == contracts.VossRunModeService || status.Service.Installed

	if s.Flags.JSON {
		payload := openStudioJSON{
			Home: openStudioHomeJSON{
				Slug: home.Slug,
				Name: home.Name,
				Path: home.Path,
			},
			StudioURL:        studioURL,
			VossURL:          vossURL,
			Mode:             status.Mode,
			ServiceInstalled: serviceInstalled,
			ServiceSupported: status.Service.Supported,
		}
		return 0, writeJSON(s.Stdout, payload)
	}

	fmt.Fprintf(s.Stdout, "studio:  %s\n", studioURL)
	fmt.Fprintf(s.Stdout, "home:    %s (%s)\n", home.Name, home.Path)
	if serviceInstalled {
		fmt.Fprintf(s.Stdout, "voss:    installed (%s)\n", status.Service.Manager)
	} else {
		fmt.Fprintln(s.Stdout, "voss:    temporary (it does not start at login)")
		fmt.Fprintf(s.Stdout, "homes:   %s\n", vossURL)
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
}
