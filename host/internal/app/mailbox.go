// An inbox between the engine and one reader of a stream. A slow reader never holds up a session.
package app

import (
	"context"
	"sync"
)

// mailbox queues items until its reader takes them. add decides how an item joins the ones that wait.
type mailbox[T any] struct {
	add func(waiting []T, item T) []T

	mu      sync.Mutex
	waiting []T
	closed  bool
	signal  chan struct{}
}

func newMailbox[T any](add func(waiting []T, item T) []T) *mailbox[T] {
	return &mailbox[T]{add: add, signal: make(chan struct{}, 1)}
}

func (m *mailbox[T]) put(item T) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.closed {
		m.waiting = m.add(m.waiting, item)
		m.wake()
	}
}

// close ends the stream after what already waits.
func (m *mailbox[T]) close() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.closed = true
	m.wake()
}

func (m *mailbox[T]) wake() {
	select {
	case m.signal <- struct{}{}:
	default:
	}
}

func (m *mailbox[T]) take() (items []T, closed bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	items, m.waiting = m.waiting, nil
	return items, m.closed
}

// deliver sends the items to out until ctx ends or the mailbox is closed.
func (m *mailbox[T]) deliver(ctx context.Context, out chan<- T) {
	for {
		items, closed := m.take()
		for _, item := range items {
			select {
			case out <- item:
			case <-ctx.Done():
				return
			}
		}
		if closed {
			return
		}
		select {
		case <-m.signal:
		case <-ctx.Done():
			return
		}
	}
}
