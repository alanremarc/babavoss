// Runs `voss --at` from its first word to the record of the call, with stand-ins for Tailscale alone.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/hud"
)

// The program that answers for Tailscale: it names the network and says where a served port leads.
const tailscaleStandIn = `#!/bin/sh
if [ "$1" = status ]; then cat "$HERE/status"; exit; fi
echo "$3" > "$HERE/target.new"
mv "$HERE/target.new" "$HERE/target"
echo "https://desk.example.ts.net/"
exec sleep 60
`

const mediaTools = `{"format":1,"code":"globalThis.__skill={tools:{'clip.list':{run:(input)=>({clip:input.clip,takes:3})},'clip.send':{run:(input)=>'sent '+input.clip},'clip.draft':{run:()=>1}}}","tools":{` +
	`"clip.list":{"description":"List the takes of a clip","input":{"clip":"string","wasTitle":"string?"},"output":{"fields":{"clip":"string","takes":"number"}},"source":{"kind":"none"},"babas":[],"cli":true},` +
	`"clip.send":{"description":"Send a clip to the channel","input":{"clip":"string"},"output":"string","source":{"kind":"none"},"babas":[],"cli":true,"consequence":{"reaches":"The channel sees the clip."}},` +
	`"clip.draft":{"description":"Only for a baba","input":{},"output":"number","source":{"kind":"none"},"babas":[]}},"babas":{}}`

// What the process printed, kept while the test swaps the standard output.
type printed struct {
	mu   sync.Mutex
	text bytes.Buffer
}

func (p *printed) Write(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.text.Write(b)
}

func (p *printed) String() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.text.String()
}

func until(t *testing.T, what string, reached func() bool) {
	t.Helper()
	for end := time.Now().Add(30 * time.Second); !reached(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("timed out waiting for " + what)
		}
	}
}

// The network between two machines: it leads the name to the loopback port and says who asks, as tailscaled does.
type network struct {
	target func() string
	login  *string
}

func (n network) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.Scheme != "https" || r.URL.Host != "desk.example.ts.net" {
		return nil, errors.New("no such machine in the stand-in network: " + r.URL.Host)
	}
	out := r.Clone(r.Context())
	for name := range out.Header {
		if strings.HasPrefix(name, "Tailscale-") {
			out.Header.Del(name)
		}
	}
	if *n.login != "" {
		out.Header.Set("Tailscale-User-Login", *n.login)
	}
	out.Host = r.URL.Host
	out.URL.Scheme, out.URL.Host = "http", n.target()
	return http.DefaultTransport.RoundTrip(out)
}

func TestCommandAtAnotherMachine(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the machine that is asked runs Linux")
	}
	// Compiling the engine under the race detector can alone outlast a script's time limit.
	if err := local.WarmEngine(); err != nil {
		t.Fatal(err)
	}
	write := func(path, text string, mode os.FileMode) {
		t.Helper()
		if os.MkdirAll(filepath.Dir(path), 0700) != nil || os.WriteFile(path, []byte(text), mode) != nil {
			t.Fatal(path)
		}
	}
	const owner = "owner@example.invalid"
	here := t.TempDir()
	t.Setenv("HERE", here)
	t.Setenv("PATH", here+":"+os.Getenv("PATH"))
	write(filepath.Join(here, "tailscale"), tailscaleStandIn, 0700)
	write(filepath.Join(here, "status"), `{"BackendState":"Running","MagicDNSSuffix":"example.ts.net","CertDomains":["desk.example.ts.net"],"Self":{"UserID":7},"User":{"7":{"LoginName":"`+owner+`"}}}`, 0600)

	// The machine that is asked: a project with tools, its record, and the address for the other devices.
	root, data := filepath.Join(t.TempDir(), "atlas"), t.TempDir()
	write(filepath.Join(root, "examples/media/dist/tools.json"), mediaTools, 0600)
	write(filepath.Join(root, "dist/grants/project/examples/media.sha256"), fmt.Sprintf("%x", sha256.Sum256([]byte(mediaTools))), 0600)
	apps, err := local.Discover(root, data)
	if err != nil {
		t.Fatal(err)
	}
	db, err := local.Open(filepath.Join(data, "voss.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	apps.Audit = db
	core := &player.Player{Applications: apps, Data: db, Version: "test"}
	access := &player.Access{Store: db}
	if err := local.WriteTailnet(data, "443"); err != nil {
		t.Fatal(err)
	}
	devices, err := local.ReadTailnet(data)
	if err != nil || devices == nil {
		t.Fatal(devices, err)
	}
	// This test asks in place of Tailscale.
	devices.User = uint32(os.Getuid())

	stdout, said := os.Stdout, new(printed)
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdout = w
	copied := make(chan struct{})
	go func() { defer close(copied); io.Copy(said, r) }()
	ctx, stop := context.WithCancel(t.Context())
	served := make(chan struct{})
	go func() {
		defer close(served)
		// The same composition as `run` gives to `open`.
		open(ctx, devices, func(target string) http.Handler {
			d := &web.Devices{Origin: devices.Origin, Owner: devices.Owner, Network: devices, Target: target, Commands: player.FromDevice{Player: core}}
			return d.Admit(web.Handler(core, hud.Files, d.Origin, "private", access.At(d.Origin.String()), d))
		}, func(h http.Handler) *http.Server { return &http.Server{Handler: h} })
	}()
	args := os.Args
	login := owner
	http.DefaultClient.Transport = network{login: &login, target: func() string {
		raw, _ := os.ReadFile(filepath.Join(here, "target"))
		return strings.TrimPrefix(strings.TrimSpace(string(raw)), "http://")
	}}
	defer func() {
		stop()
		<-served
		devices.Shut(func(string) bool { return true })
		http.DefaultClient.Transport = nil
		os.Args, os.Stdout = args, stdout
		w.Close()
		<-copied
	}()
	until(t, "the address for the other devices", func() bool {
		return strings.Contains(said.String(), "Voss https://desk.example.ts.net/  ·  on your other devices")
	})

	// The other machine: the command line as a person types it, through `run`.
	calls := 0
	at := func(words ...string) (string, error) {
		t.Helper()
		calls++
		before, mark := len(said.String()), fmt.Sprintf("\x00end of command %d\n", calls)
		os.Args = append([]string{"voss"}, words...)
		err := run()
		fmt.Fprint(os.Stdout, mark)
		until(t, "the output of the command", func() bool { return strings.HasSuffix(said.String(), mark) })
		text := said.String()
		return text[before : len(text)-len(mark)], err
	}
	// The same words on the machine itself.
	here2 := func(words ...string) (string, error) {
		var out bytes.Buffer
		err := web.Command(t.Context(), core, words, &out)
		return out.String(), err
	}
	same := func(remote []string, localWords ...string) (string, error) {
		t.Helper()
		got, gotErr := at(remote...)
		want, wantErr := here2(localWords...)
		if got != want || (gotErr == nil) != (wantErr == nil) || gotErr != nil && gotErr.Error() != wantErr.Error() {
			t.Fatalf("%v\nat the machine: %q %v\non the machine: %q %v", remote, got, gotErr, want, wantErr)
		}
		return got, gotErr
	}

	list, err := same([]string{"--at", "desk", "tools"}, "tools")
	if err != nil || !strings.Contains(list, "\n  media clip list  List the takes of a clip\n") || !strings.Contains(list, "\n  --reaches media clip send  Send a clip to the channel\n") || strings.Contains(list, "draft") {
		t.Fatal("expected the tools of the command line", list, err)
	}
	help, err := same([]string{"--at", "desk.example.ts.net", "media", "clip", "list", "--help"}, "media", "clip", "list", "--help")
	if err != nil || help != "List the takes of a clip\nvoss [--project name[@worktree]] media clip list --clip <string> [--was-title <string>]\n" {
		t.Fatal(help, err)
	}
	help, err = same([]string{"--at", "desk", "media", "clip", "send", "--help"}, "media", "clip", "send", "--help")
	if err != nil || !strings.Contains(help, "It reaches other people: The channel sees the clip.\nvoss --reaches ") {
		t.Fatal(help, err)
	}

	// A real call runs the program of the tool there and brings back its JSON.
	result, err := at("--at", "desk", "--project", "atlas", "media", "clip", "list", "--clip", "042")
	var takes struct {
		Clip  string
		Takes int
	}
	if err != nil || !strings.HasSuffix(result, "\n") || json.Unmarshal([]byte(result), &takes) != nil || takes.Clip != "042" || takes.Takes != 3 {
		t.Fatalf("%q %v", result, err)
	}
	if result, err = at("--reaches", "--at", "desk", "media", "clip", "send", "--clip", "042"); err != nil || result != "\"sent 042\"\n" {
		t.Fatalf("%q %v", result, err)
	}

	// What the command line refuses arrives in its own words, and nothing starts.
	refused := map[string][]string{
		"Not started.\nIt reaches other people: The channel sees the clip.\nTo run it, begin the command with: voss --reaches": {"media", "clip", "send", "--clip", "042"},
		"Not started. This tool has no such consequence, so begin the command with: voss":                                      {"--reaches", "media", "clip", "list", "--clip", "042"},
		"unknown project or invalid worktree":     {"--project", "nowhere", "tools"},
		"use voss tools for available operations": {"media", "clip"},
		"expected --field value":                  {"media", "clip", "list", "clip"},
	}
	for reason, words := range refused {
		said := 0
		for said < len(words) && strings.HasPrefix(words[said], "--") && words[said] != "--project" {
			said++
		}
		remote := slices.Concat(words[:said], []string{"--at", "desk"}, words[said:])
		if out, err := same(remote, words...); err == nil || err.Error() != reason || out != "" {
			t.Fatalf("%v: expected %q, got %q %v", words, reason, out, err)
		}
	}
	// What the tool refuses is recorded there, and the caller learns which record.
	if out, err := at("--at", "desk", "media", "clip", "list"); err == nil || !strings.HasPrefix(err.Error(), "invalid_input (") || out != "" {
		t.Fatal(out, err)
	}
	if out, err := at("--at", "desk", "media", "clip", "draft"); err == nil || !strings.HasPrefix(err.Error(), "access_denied (") || out != "" {
		t.Fatal("a tool that is not for the command line ran", out, err)
	}

	// Only the owner's devices get in, to the command line and to the pages.
	page := func() int {
		t.Helper()
		res, err := http.Get("https://desk.example.ts.net/")
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if code := page(); code != 200 {
		t.Fatal("the owner got no page", code)
	}
	for _, login = range []string{"guest@example.invalid", ""} {
		out, err := at("--at", "desk", "media", "clip", "list", "--clip", "042")
		if err == nil || err.Error() != "https://desk.example.ts.net refused: This Voss opens for the devices of its owner only." || out != "" {
			t.Fatalf("%q sent a command: %q %v", login, out, err)
		}
		if code := page(); code != 403 {
			t.Fatalf("%q got a page: %d", login, code)
		}
	}
	login = owner

	// A name that is none of the network reaches nobody.
	for _, words := range [][]string{{"--at", "desk.example.com", "tools"}, {"--at"}, {"--reaches", "--at", ""}} {
		if out, err := at(words...); err == nil || out != "" {
			t.Fatal("expected no machine", words, out)
		}
	}

	// The record tells a call of another device from one of this machine.
	if _, err := here2("media", "clip", "list", "--clip", "042"); err != nil {
		t.Fatal(err)
	}
	rows, err := db.Query("SELECT value FROM personal WHERE kind='invocation'")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var recorded []string
	for rows.Next() {
		var raw string
		var call domain.Invocation
		if rows.Scan(&raw) != nil || json.Unmarshal([]byte(raw), &call) != nil || call.Interface != "cli" || call.Scope != "project" {
			t.Fatal("unexpected record", raw)
		}
		recorded = append(recorded, call.Caller+" "+call.Operation+" "+call.Outcome)
	}
	slices.Sort(recorded)
	want := []string{
		"device media.clip.draft access_denied",
		"device media.clip.list completed",
		"device media.clip.list invalid_input",
		"device media.clip.send completed",
		"local media.clip.list completed",
	}
	if !slices.Equal(recorded, want) {
		t.Fatalf("recorded\n%s\nwant\n%s", strings.Join(recorded, "\n"), strings.Join(want, "\n"))
	}
}
