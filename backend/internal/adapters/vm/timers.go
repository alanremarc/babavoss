// The timers of a VM: setTimeout and setInterval, run by Go.
package vm

import (
	"sync"
	"time"
)

type qjsTimer struct {
	mu      sync.Mutex
	stopped bool
	timer   *time.Timer
	repeat  bool
	delay   time.Duration
}

func (t *qjsTimer) stop() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.stopped = true
	t.timer.Stop()
}

func (inst *qjsInstance) scheduleTimer(id int64, delayMs int64, repeat bool) {
	delay := time.Duration(max(delayMs, 0)) * time.Millisecond

	t := &qjsTimer{
		repeat: repeat,
		delay:  delay,
	}

	var fire func()
	fire = func() {
		t.mu.Lock()
		if t.stopped {
			t.mu.Unlock()
			return
		}
		if t.repeat {
			t.timer = time.AfterFunc(max(t.delay, time.Millisecond), fire)
		}
		t.mu.Unlock()

		select {
		case inst.actorCh <- actorEvent{kind: actorEventTimer, timerID: id}:
		case <-inst.ctx.Done():
		}
	}

	t.mu.Lock()
	t.timer = time.AfterFunc(delay, fire)
	t.mu.Unlock()

	inst.timersMu.Lock()
	if prev, ok := inst.timers[id]; ok {
		prev.stop()
	}
	inst.timers[id] = t
	inst.timersMu.Unlock()
}

func (inst *qjsInstance) clearTimer(id int64) {
	inst.timersMu.Lock()
	t, ok := inst.timers[id]
	if ok {
		delete(inst.timers, id)
	}
	inst.timersMu.Unlock()

	if ok {
		t.stop()
	}
}

func (inst *qjsInstance) stopAllTimers() {
	inst.timersMu.Lock()
	all := make([]*qjsTimer, 0, len(inst.timers))
	for id, t := range inst.timers {
		all = append(all, t)
		delete(inst.timers, id)
	}
	inst.timersMu.Unlock()

	for _, t := range all {
		t.stop()
	}
}
