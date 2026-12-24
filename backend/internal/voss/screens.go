// Screens: a page that shows a baba is connected here. It asks for views, sends actions, and is told when the view changes.
package voss

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const maxFrameBytes = 32 << 20

// screen is one connected page. Its requests are answered one after another.
type screen struct {
	id       string
	page     servedPage
	conn     *websocket.Conn
	ctx      context.Context
	cancel   context.CancelFunc
	requests chan contracts.ScreenToVoss

	writeMu   sync.Mutex
	closeOnce sync.Once
}

func (s *screen) send(frame contracts.VossToScreen) {
	data, err := json.Marshal(frame)
	if err != nil {
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	ctx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
	defer cancel()
	_ = s.conn.Write(ctx, websocket.MessageText, data)
}

// refuse answers a request with what went wrong. Without an id it says that the baba cannot run.
func (s *screen) refuse(id string, shape contracts.HostErrorShape) {
	s.send(contracts.VossToScreen{Type: "error", ID: id, Error: &shape})
}

func (s *screen) close(code websocket.StatusCode, reason string) {
	s.closeOnce.Do(func() {
		s.cancel()
		_ = s.conn.Close(code, reason)
	})
}

// receive hands every frame of the page to take, until the connection ends.
func (s *screen) receive(take func(contracts.ScreenToVoss)) {
	for {
		_, raw, err := s.conn.Read(s.ctx)
		if err != nil {
			return
		}
		var msg contracts.ScreenToVoss
		if json.Unmarshal(raw, &msg) == nil {
			take(msg)
		}
	}
}

// serveConnection connects a page that the voss served, which proves itself by its token.
func (v *Voss) serveConnection(w http.ResponseWriter, r *http.Request, host core.ParsedHostRoute) {
	query := r.URL.Query()
	token := query.Get("token")
	page, ok := v.pages.find(token)
	if !ok {
		http.Error(w, "Invalid or expired launch token", http.StatusUnauthorized)
		return
	}
	if host.Kind == core.HostRouteBaba {
		if host.BabaID != page.babaID || page.settings && host.Skill != page.skill {
			http.Error(w, "Launch token origin mismatch", http.StatusForbidden)
			return
		}
	} else if query.Get("babaId") != page.babaID || page.settings && query.Get("skill") != page.skill {
		http.Error(w, "Launch token scope mismatch", http.StatusForbidden)
		return
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		v.logf("websocket accept error (%s): %v", r.URL.Path, err)
		return
	}
	conn.SetReadLimit(maxFrameBytes)
	ctx, cancel := context.WithCancel(context.Background())
	s := &screen{
		id:       "screen-" + randomHex(4),
		page:     page,
		conn:     conn,
		ctx:      ctx,
		cancel:   cancel,
		requests: make(chan contracts.ScreenToVoss, 64),
	}
	v.pages.connected(token)
	defer v.pages.left(token)
	if page.settings {
		v.serveSettingsPage(s)
	} else {
		v.serveScreen(s)
	}
}

// serveScreen shows a baba on a screen until its connection ends.
func (v *Voss) serveScreen(s *screen) {
	baba := v.liveBaba(s.page.babaID)
	if baba == nil {
		s.close(websocket.StatusPolicyViolation, "the baba was closed")
		return
	}
	baba.mu.Lock()
	baba.screens[s] = true
	baba.mu.Unlock()

	answered := make(chan struct{})
	go func() {
		defer close(answered)
		v.screenConnected(s, baba)
		for {
			select {
			case <-s.ctx.Done():
				return
			case msg := <-s.requests:
				v.answerScreen(s, baba, msg)
			}
		}
	}()
	s.receive(func(msg contracts.ScreenToVoss) {
		if msg.Type == "call" {
			s.refuse(msg.ID, contracts.HostErrorShape{Code: contracts.E_INVALID_REQUEST, Message: "a page makes no host calls: the baba's program makes them"})
			return
		}
		select {
		case s.requests <- msg:
		case <-s.ctx.Done():
		}
	})
	s.cancel()
	<-answered
	v.screenLeft(s, baba)
}

func (v *Voss) answerScreen(s *screen, baba *liveBaba, msg contracts.ScreenToVoss) {
	var answer func(context.Context, *operation, *screen, contracts.ScreenToVoss)
	switch msg.Type {
	case "act":
		answer = v.actForScreen
	case "view":
		answer = v.viewForScreen
	default:
		v.answerSkillSettings(s, msg)
		return
	}
	// It goes on without waiting when a host call waits for the person, so the page's other requests keep flowing.
	_, _, _ = operate(s.ctx, baba, contracts.AuditActorPerson, func(ctx context.Context, op *operation) (struct{}, error) {
		answer(context.WithoutCancel(ctx), op, s, msg) // what a person did is finished, also when they close the page
		return struct{}{}, nil
	}, func(struct{}, error) {})
}

// screenConnected wakes the baba for a screen. The screen of one that waits stays connected, to load again when it can run.
func (v *Voss) screenConnected(s *screen, baba *liveBaba) {
	ctx := context.Background()
	if err := baba.acquire(s.ctx); err != nil {
		s.close(websocket.StatusPolicyViolation, "the baba was closed")
		return
	}
	defer baba.release()

	if _, err := v.wake(ctx, baba); err != nil {
		s.refuse("", errorShape(err))
		if waits, _ := waitsIn(err); waits != "" {
			return
		}
		s.close(websocket.StatusPolicyViolation, "the baba cannot run here")
		return
	}
	baba.mu.Lock()
	reloaded := baba.reloading // the voss asked this page to load again, so no person opened anything
	baba.reloading = false
	baba.mu.Unlock()

	baba.stopLeaveTimer()
	effect, info := v.noteScreens(baba, !reloaded)
	v.noteOpen(baba)
	v.noteStatus(ctx, baba, effect, contracts.AuditActorPerson)
	s.send(contracts.VossToScreen{Type: "screen", Gen: info.Gen})
}

// noteScreens brings the baba's status in line with its open screens.
func (v *Voss) noteScreens(baba *liveBaba, byPerson bool) (*contracts.BabaTransitionEffect, contracts.BabaInfo) {
	ids := []string{}
	for _, s := range baba.openScreens() {
		ids = append(ids, s.id)
	}
	return v.babas.SetScreens(baba.id, ids, byPerson)
}

// screenLeft notes that a screen went away. The baba counts as shown a little longer, for the page may only be loading again.
func (v *Voss) screenLeft(s *screen, baba *liveBaba) {
	if v.liveBaba(baba.id) != baba || v.isStopped() {
		return
	}
	baba.mu.Lock()
	delete(baba.screens, s)
	left := len(baba.screens)
	baba.mu.Unlock()
	if left > 0 {
		v.noteScreens(baba, false)
		return
	}

	baba.stopLeaveTimer()
	baba.mu.Lock()
	defer baba.mu.Unlock()
	wait := v.screenGrace
	if baba.reloading {
		wait = v.pageWait
	}
	var timer *time.Timer
	timer = time.AfterFunc(wait, func() {
		baba.mu.Lock()
		stale, reloaded := baba.leaveTimer != timer, baba.reloading
		if !stale {
			baba.leaveTimer, baba.reloading = nil, false
		}
		baba.mu.Unlock()
		if !stale && !v.isStopped() {
			v.noLongerShown(baba, !reloaded)
		}
	})
	baba.leaveTimer = timer
}

func (v *Voss) noLongerShown(baba *liveBaba, byPerson bool) {
	ctx := context.Background()
	effect, _ := v.noteScreens(baba, byPerson)
	v.noteStatus(ctx, baba, effect, contracts.AuditActorPerson)
	baba.touch()
	if !v.awake(baba.id) && baba.acquireWithin(time.Second) { // it could not run, and nobody looks any more
		defer baba.release()
		if !v.awake(baba.id) && len(baba.openScreens()) == 0 {
			v.settle(ctx, baba.id)
		}
	}
}

// showOnScreens sends a view to every screen of the baba, except the one that already has it.
func (v *Voss) showOnScreens(baba *liveBaba, gen int, view contracts.BabaView, except *screen) {
	for _, s := range baba.openScreens() {
		if s != except {
			s.send(contracts.VossToScreen{Type: "view_push", Gen: gen, View: &view})
		}
	}
}
