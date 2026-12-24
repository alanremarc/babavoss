// The memory of one VM, and its limit.
package quickjs

import (
	"github.com/tetratelabs/wazero/experimental"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// boundedMemory grows up to limit. A VM that asks for more is ended. The heap limit of QuickJS does not count what the wasm
// build allocates, so the limit is set on the linear memory as a whole.
type boundedMemory struct {
	buffer []byte
	limit  uint64
	onFull func()
}

func (m *boundedMemory) Reallocate(size uint64) []byte {
	if size > m.limit {
		m.onFull()
		return nil
	}
	if size > uint64(cap(m.buffer)) {
		grown := make([]byte, size, min(m.limit, max(size, 2*uint64(cap(m.buffer)))))
		copy(grown, m.buffer)
		m.buffer = grown
	}
	m.buffer = m.buffer[:size]
	return m.buffer
}

func (m *boundedMemory) Free() { m.buffer = nil }

func (v *vm) memory() experimental.MemoryAllocator {
	return experimental.MemoryAllocatorFunc(func(_, _ uint64) experimental.LinearMemory {
		return &boundedMemory{limit: uint64(v.limits.memoryLimit), onFull: func() {
			v.abort(domain.NewError(domain.E_PROGRAM, "the program needs more memory than the %d MiB a VM may hold", v.limits.memoryLimit>>20))
		}}
	})
}
