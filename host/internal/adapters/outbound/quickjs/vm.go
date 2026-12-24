// One running VM: the messages that wait for its goroutine, the turns that wait for each other, and how it ends.
package quickjs

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// message is what bootstrap.js reads in handle(): a request ("describe", "boot", "view", "text", "act", "dump"), a
// "call_result", a "watch", or a "timer".
type message struct {
	Type    string               `json:"type"`
	ID      string               `json:"id,omitempty"`
	At      *int64               `json:"at,omitempty"`
	Cause   *ports.CallCause     `json:"cause,omitempty"`
	Route   string               `json:"route"`
	Action  string               `json:"action,omitempty"`
	Payload any                  `json:"payload,omitempty"` // the program gets undefined for none
	Found   *domain.BootFound    `json:"found"`
	View    *domain.SessionView  `json:"view,omitempty"`
	Result  any                  `json:"result,omitempty"`
	Error   *callError           `json:"error,omitempty"`
	Event   *domain.FsWatchEvent `json:"event,omitempty"`
	Timer   int64                `json:"timer,omitempty"`
}

type callError struct {
	Code    domain.ErrorCode `json:"code,omitempty"`
	Message string           `json:"message"`
}

type vm struct {
	spec        ports.VMSpec
	sealed      bool // it has no window.__babavossHost
	limits      Runner
	sandboxDir  string
	description domain.ProgramDescription // set before Launch returns

	ctx       context.Context // ends with the VM, and its cause says why
	cancel    context.CancelCauseFunc
	loaded    chan error
	actorDone chan struct{}
	wake      chan struct{} // the inbox has something

	mu        sync.Mutex
	inbox     []string // messages for the actor, in order
	turnSeq   int
	waiting   []*turn          // requests that wait for the current one
	current   *turn            // the request the program works on
	callTurns map[string]*turn // by host call in flight, the request it was made in
	timers    map[int64]*time.Timer
}

// turn is one request, from when it is asked until the program has answered it.
type turn struct {
	id      string
	raw     string
	answer  chan reply
	calls   int           // its host calls in flight
	started time.Time     // when the program last began to work without a host call
	spent   time.Duration // on the work before started
	limit   *time.Timer   // stopped while calls are in flight
}

type reply struct {
	result  json.RawMessage // empty when the program gave nothing that JSON has a form for
	failure string
	failed  bool
}

var errStopped = errors.New("the VM of this session has stopped")

func (v *vm) Done() <-chan struct{} { return v.ctx.Done() }

func (v *vm) Stop(ctx context.Context) error {
	v.abort(errStopped)
	select {
	case <-v.actorDone:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// discard ends a VM that nobody was given.
func (v *vm) discard() {
	ctx, cancel := context.WithTimeout(context.Background(), stopTimeout)
	defer cancel()
	_ = v.Stop(ctx)
}

// abort ends the VM. Only the first reason counts.
func (v *vm) abort(reason error) {
	v.cancel(reason)
	v.stopTimers()
}

// ended is the reason why the VM is gone.
func (v *vm) ended() error { return context.Cause(v.ctx) }

func (v *vm) nextMessage() (raw string, ok bool) {
	for {
		if v.ctx.Err() != nil {
			return "", false
		}
		v.mu.Lock()
		if len(v.inbox) > 0 {
			raw, v.inbox = v.inbox[0], v.inbox[1:]
			v.mu.Unlock()
			return raw, true
		}
		v.mu.Unlock()
		select {
		case <-v.wake:
		case <-v.ctx.Done():
		}
	}
}

// post puts a message into the inbox. It never waits, so the actor may call it too. The caller holds mu.
func (v *vm) post(raw string) {
	v.inbox = append(v.inbox, raw)
	select {
	case v.wake <- struct{}{}:
	default:
	}
}

// ask puts a request behind the ones before it, and waits for the program's answer. what names the function of the program
// that answers, for errors.
func (v *vm) ask(ctx context.Context, what string, msg message) (json.RawMessage, error) {
	if ctx.Err() != nil {
		return nil, callerGone(ctx)
	}
	v.mu.Lock()
	v.turnSeq++
	msg.ID = strconv.Itoa(v.turnSeq)
	v.mu.Unlock()
	raw, err := json.Marshal(msg)
	if err != nil {
		return nil, domain.NewError(domain.E_INVALID, "the program cannot be given this as JSON: %v", err)
	}

	asked := &turn{id: msg.ID, raw: string(raw), answer: make(chan reply, 1)}
	v.mu.Lock()
	v.waiting = append(v.waiting, asked)
	v.startNextTurn()
	v.mu.Unlock()

	select {
	case answer := <-asked.answer:
		return answer.read(what)
	case <-v.ctx.Done():
		select {
		case answer := <-asked.answer: // it came just before the end
			return answer.read(what)
		default:
			return nil, v.ended()
		}
	case <-ctx.Done():
		v.mu.Lock()
		v.waiting = slices.DeleteFunc(v.waiting, func(t *turn) bool { return t == asked })
		v.mu.Unlock()
		return nil, callerGone(ctx)
	}
}

func (r reply) read(what string) (json.RawMessage, error) {
	if !r.failed {
		return r.result, nil
	}
	if what == "" {
		return nil, domain.NewError(domain.E_PROGRAM, "%s", r.failure)
	}
	return nil, domain.NewError(domain.E_PROGRAM, "%s failed: %s", what, r.failure)
}

// callerGone says why a caller stopped waiting.
func callerGone(ctx context.Context) error {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return domain.NewError(domain.E_TIMEOUT, "the program did not answer in time")
	}
	return ctx.Err()
}

// startNextTurn hands the program the next request when it has answered the last. The caller holds mu.
func (v *vm) startNextTurn() {
	if v.current != nil || len(v.waiting) == 0 {
		return
	}
	next := v.waiting[0]
	v.waiting = v.waiting[1:]
	v.current = next
	next.started = time.Now()
	next.limit = time.AfterFunc(v.limits.turnTimeout, func() { v.checkTurn(next) })
	v.post(next.raw)
}

// checkTurn ends the VM when the program has worked on a request for longer than turnTimeout, host calls not counted.
func (v *vm) checkTurn(t *turn) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.current != t || t.calls > 0 {
		return
	}
	left := v.limits.turnTimeout - (t.spent + time.Since(t.started))
	if left > 0 {
		t.limit.Reset(left)
		return
	}
	v.cancel(domain.NewError(domain.E_TIMEOUT, "the program did not answer within %s", v.limits.turnTimeout))
}

// takeReply gives an answer to whoever asked, and lets the next request in.
func (v *vm) takeReply(id string, ok bool, text string) {
	v.mu.Lock()
	answered := v.current
	if answered == nil || answered.id != id {
		v.mu.Unlock()
		return
	}
	answered.limit.Stop()
	v.current = nil
	v.startNextTurn()
	v.mu.Unlock()

	if ok {
		answered.answer <- reply{result: json.RawMessage(text)}
	} else {
		answered.answer <- reply{failure: text, failed: true}
	}
}

// startCall makes a host call away from the actor, and posts how it ended. The request it was made in spends no time while
// one of its calls is in flight.
func (v *vm) startCall(id string, name domain.HostCallName, params json.RawMessage, cause ports.CallCause) {
	v.mu.Lock()
	if t := v.current; t != nil {
		if t.calls == 0 {
			t.spent += time.Since(t.started)
			t.limit.Stop()
		}
		t.calls++
		v.callTurns[id] = t
	}
	v.mu.Unlock()
	go func() {
		raw := v.runCall(id, name, params, cause)
		v.mu.Lock()
		defer v.mu.Unlock()
		if t := v.callTurns[id]; t != nil {
			delete(v.callTurns, id)
			t.calls--
			if t.calls == 0 && v.current == t && v.ctx.Err() == nil {
				t.started = time.Now()
				t.limit.Reset(v.limits.turnTimeout - t.spent) // at once when nothing is left
			}
		}
		v.post(raw)
	}()
}

func (v *vm) runCall(id string, name domain.HostCallName, params json.RawMessage, cause ports.CallCause) string {
	var result any
	err := error(domain.NewError(domain.E_OFF, "this VM makes no host calls"))
	if v.spec.Calls != nil {
		result, err = v.spec.Calls.Call(v.ctx, v, name, params, cause)
	}
	if err == nil {
		var raw []byte
		if raw, err = json.Marshal(message{Type: "call_result", ID: id, Result: result}); err == nil {
			return string(raw)
		}
	}
	failure := callError{Message: err.Error()}
	var coded *domain.Error
	if errors.As(err, &coded) {
		failure = callError{Code: coded.Code, Message: coded.Message}
	}
	raw, _ := json.Marshal(message{Type: "call_result", ID: id, Error: &failure}) // never fails
	return string(raw)
}

func (v *vm) setTimer(id int64, delay time.Duration) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.ctx.Err() != nil {
		return
	}
	v.timers[id] = time.AfterFunc(delay, func() {
		raw, _ := json.Marshal(message{Type: "timer", Timer: id}) // never fails
		v.mu.Lock()
		defer v.mu.Unlock()
		if _, set := v.timers[id]; set {
			delete(v.timers, id)
			v.post(string(raw))
		}
	})
}

func (v *vm) clearTimer(id int64) {
	v.mu.Lock()
	defer v.mu.Unlock()
	if timer, set := v.timers[id]; set {
		timer.Stop()
		delete(v.timers, id)
	}
}

func (v *vm) stopTimers() {
	v.mu.Lock()
	defer v.mu.Unlock()
	for id, timer := range v.timers {
		timer.Stop()
		delete(v.timers, id)
	}
	if v.current != nil {
		v.current.limit.Stop()
	}
}
