// The API: every route under /__api/, who may ask, and how a request is read and answered.
package voss

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const apiPath = "/__api/"

// api answers /__api/. Only the ping needs no token.
func (v *Voss) api() http.Handler {
	mux := http.NewServeMux()
	route := func(pattern string, handle func(*http.Request) (any, error)) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			body, err := handle(r)
			if err != nil {
				v.writeError(w, r, err)
				return
			}
			writeJSON(w, answerStatus(body), body)
		})
	}

	route("GET /__api/babas", v.apiListBabas)
	route("POST /__api/babas", v.apiOpenBaba)
	route("DELETE /__api/babas/{babaId}", v.apiDeleteBaba)
	route("POST /__api/babas/{babaId}/close", babaRoute(v, v.closeBaba))
	route("POST /__api/babas/{babaId}/reload", babaRoute(v, v.reloadBaba))
	route("POST /__api/babas/{babaId}/reset", babaRoute(v, v.resetBaba))
	route("POST /__api/babas/{babaId}/undo", v.apiUndo)
	route("GET /__api/babas/{babaId}/snapshots", v.apiSnapshots)
	route("POST /__api/babas/{babaId}/rename", v.apiRenameBaba)
	route("POST /__api/babas/{babaId}/avatar", v.apiChangeAvatar)
	route("POST /__api/give", v.apiGive)
	route("GET /__api/address", v.apiAddress)
	route("POST /__api/view", v.apiView)
	route("POST /__api/act", v.apiAct)
	route("POST /__api/batch", v.apiBatch)
	route("GET /__api/calls", v.apiHeldCalls)
	route("POST /__api/calls/{id}", v.apiAnswerCall)

	route("GET /__api/homes", v.apiListHomes)
	route("POST /__api/homes", v.apiAddHome)
	route("DELETE /__api/homes/{slug}", v.apiRemoveHome)
	route("GET /__api/fs/discover", v.apiDiscoverFolders)
	route("GET /__api/fs/browse", v.apiBrowseFolder)
	route("POST /__api/fs/pick", v.apiPickFolder)
	route("GET /__api/skills", v.apiListSkills)
	route("GET /__api/promptware", v.apiListPromptware)
	route("GET /__api/promptware/{slug}", v.apiPromptware)

	route("GET /__api/settings", v.apiSettings)
	route("PATCH /__api/settings", v.apiChangeSettings)
	route("POST /__api/settings/preview", v.apiPreviewSettings)
	route("GET /__api/audit", v.apiAudit)
	route("PATCH /__api/audit/settings", v.apiChangeAuditSettings)
	route("GET /__api/diagnose", v.apiDiagnose)
	route("GET /__api/journal", v.apiReadJournal)
	route("POST /__api/journal", v.apiWriteJournal)

	route("GET /__api/status", v.apiStatus)
	route("POST /__api/restart", v.apiRestart)
	route("POST /__api/shutdown", v.apiShutdown)
	route("POST /__api/service/install", v.apiInstallService)
	route("POST /__api/service/remove", v.apiRemoveService)
	mux.HandleFunc("GET /__api/events", v.serveEvents)
	route(apiPath, unknownRoute)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			w.Header().Set("Cache-Control", "no-store")
			writeJSON(w, http.StatusOK, v.ping())
		case !v.isAuthorized(r):
			v.writeError(w, r, refuse(http.StatusUnauthorized, contracts.E_UNAUTHORIZED, "missing or invalid voss token"))
		case strings.HasPrefix(r.URL.Path, "/__api/babas//"):
			v.writeError(w, r, refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "missing babaId"))
		case r.Method == http.MethodHead || path.Clean(r.URL.Path) != strings.TrimSuffix(r.URL.Path, "/"):
			_, err := unknownRoute(r) // the mux would answer HEAD like GET, and an unclean path with a redirect
			v.writeError(w, r, err)
		default:
			mux.ServeHTTP(w, r)
		}
	})
}

func (v *Voss) isAuthorized(r *http.Request) bool {
	// A browser cannot send a header with an event stream.
	return r.Header.Get("Authorization") == "Bearer "+v.token ||
		(r.URL.Path == "/__api/events" && r.URL.Query().Get("token") == v.token)
}

func unknownRoute(r *http.Request) (any, error) {
	return nil, notFound("unknown api route %s", r.URL.Path)
}

// refusal is an answer other than 200 that is no failure of the voss.
type refusal struct {
	status int
	shape  contracts.HostErrorShape
}

func (r refusal) Error() string { return r.shape.Message }

func refuse(status int, code contracts.ErrorCode, format string, args ...any) error {
	return refusal{status, contracts.HostErrorShape{Code: code, Message: fmt.Sprintf(format, args...)}}
}

func notFound(format string, args ...any) error {
	return refuse(http.StatusNotFound, contracts.E_NOT_FOUND, format, args...)
}

func invalid(err error) error {
	return refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "%v", err)
}

// needsPerson fails unless a person confirmed the request in Studio.
func needsPerson(r *http.Request, why string) error {
	if r.Header.Get("X-Baba-Consent") != "user-confirmed" {
		return refuse(http.StatusForbidden, contracts.E_UNAUTHORIZED, "%s", why)
	}
	return nil
}

func (v *Voss) writeError(w http.ResponseWriter, r *http.Request, err error) {
	var refused refusal
	if !errors.As(err, &refused) {
		shape := errorShape(err)
		refused = refusal{errorStatus(shape), contracts.HostErrorShape{Code: shape.Code, Message: shape.Message}}
	}
	if refused.status == http.StatusInternalServerError {
		v.logf("%s %s error: %v", r.Method, r.URL.Path, err)
		refused.shape = contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
	}
	writeJSON(w, refused.status, map[string]any{"error": refused.shape})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	raw, err := json.Marshal(body)
	if err != nil {
		status, raw = http.StatusInternalServerError, []byte(`{"error":{"code":"E_INTERNAL","message":"failed to serialize response"}}`)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(raw)
}

// answerStatus is the HTTP status of an answer that was given without an error.
func answerStatus(body any) int {
	switch answer := body.(type) {
	case contracts.ApiActResponse:
		return answer.Status
	case contracts.ApiServiceActionResponse:
		if !answer.OK {
			return http.StatusBadRequest
		}
	}
	return http.StatusOK
}

// decode reads the JSON body of a request, and the home it names. No body is an empty one.
func decode[T any](v *Voss, r *http.Request) (body T, homeDir string, err error) {
	raw, err := io.ReadAll(r.Body)
	if err != nil || len(bytes.TrimSpace(raw)) == 0 {
		return body, "", err
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return body, "", err
	}
	var home contracts.ApiHomeRequest
	if err := json.Unmarshal(raw, &home); err != nil {
		return body, "", err
	}
	return body, v.homeFrom(r.Context(), home.Home, home.HomeDir), nil
}
