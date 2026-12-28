// Browser-side framing and request bridge for a single isolated document.
;(() => {
  const { port1: port, port2 } = new MessageChannel()
  const pending = new Map(),
    listeners = new Set(),
    snapshots = new WeakMap()
  let sequence = 0,
    current,
    generation,
    resolve
  const ready = new Promise((done) => (resolve = done))
  const call = (op, params = {}) =>
    ready.then(
      () =>
        new Promise((ok, fail) => {
          const id = ++sequence
          pending.set(id, { ok, fail })
          port.postMessage({ id, op, ...params })
        })
    )
  port.onmessage = ({ data }) => {
    if (data.frame) {
      current = data.frame
      generation = data.generation
      resolve()
      for (const fn of listeners) fn()
      return
    }
    const p = pending.get(data.id)
    if (!p) return
    pending.delete(data.id)
    if (data.error) p.fail(new Error(data.error))
    else p.ok(data.value)
  }
  window.voss = {
    ready,
    frame: {
      current() {
        const copy = structuredClone(current)
        snapshots.set(copy, generation)
        return copy
      },
      update: (patch, options = {}) => call("update", { patch, replace: !!options.replace }),
      subscribe(fn) {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    },
    hud: {
      dirty: (value) => call("dirty", { value: Boolean(value) }),
      describe: (value, frame) => call("describe", { value, generation: frame ? snapshots.get(frame) : generation }),
    },
    open: (url) => call("open", { url }),
    agent: { ask: (message) => call("ask", { message }) },
    host: {
      read: (name, value) => call("read", { name, value }),
      write: (name, value) => call("write", { name, value }),
    },
    storage: {
      get: (name) => call("storage.get", { name }),
      set: (name, value) => call("storage.set", { name, value }),
    },
  }
  parent.postMessage("voss:connect", "*", [port2])
})()
