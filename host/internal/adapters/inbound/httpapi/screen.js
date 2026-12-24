// Sets window.__babavossScreen, the only way of a screen to its session
(() => {
  const config = window.__BABAVOSS_SCREEN__
  delete window.__BABAVOSS_SCREEN__
  const base = new URL("/__api/sessions/" + encodeURIComponent(config.sessionId), location.href).href
  const listeners = new Set()
  let gen = config.gen
  let route = config.route || "" // empty while the screen follows the session's own route
  let last = null
  let stream = null

  const root = document.documentElement
  const showAppearance = (mode) => {
    root.dataset.appearance = mode
    root.style.colorScheme = mode === "system" ? "light dark" : mode
  }
  showAppearance(config.appearance)

  const heard = (change) => {
    if (change.gen < gen) return
    gen = change.gen
    last = change
  }

  const request = async (path, init) => {
    const answer = await fetch(base + path, {
      ...init,
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: "Bearer " + config.screenToken },
    })
    const body = await answer.json()
    if (!answer.ok && answer.status !== 422) throw new Error(body.message || "the request failed with " + answer.status)
    return body
  }

  // On an in-daemon skill rebuild, keep the active screenToken. After a daemon restart, a page of its own drops the stale
  // token, so that the browser's cookie (or local loopback access) mints a fresh one from the new daemon.
  const reload = (keepToken = true) => {
    const page = new URL(location.href)
    if (keepToken) page.searchParams.set("screenToken", config.screenToken)
    else page.searchParams.delete("screenToken")
    location.replace(page)
  }

  // The opaque origin of a frame sends no SameSite cookie, so only the page around it can load the screen again.
  const recover = () => {
    if (window.parent && window.parent !== window) window.parent.postMessage({ type: "babavoss:reload-screen" }, "*")
    else reload(false)
  }

  const connect = () => {
    if (stream) stream.close()
    const query = new URLSearchParams({ viewer: "1", screenToken: config.screenToken })
    if (route) query.set("route", route)
    const current = new EventSource(base + "/events?" + query)
    stream = current
    current.addEventListener("view_change", (event) => {
      const data = JSON.parse(event.data)
      const change = { gen: data.gen, view: data.view }
      heard(change)
      if (last !== change) return
      for (const listener of [...listeners]) {
        try {
          listener(change)
        } catch (error) {
          console.error(error)
        }
      }
    })
    current.addEventListener("reload", () => reload(true))
    current.addEventListener("appearance", (event) => showAppearance(JSON.parse(event.data).appearance))
    current.addEventListener("session_error", (event) => console.error("babavoss: " + JSON.parse(event.data).message))
    current.addEventListener("error", () => {
      if (current.readyState === EventSource.CLOSED && stream === current) setTimeout(recover, 1000)
    })
  }

  const follow = (next) => {
    if (!next || next === route) return
    route = next
    connect()
  }

  const screen = {
    get gen() {
      return gen
    },
    async view(wanted) {
      follow(wanted)
      const at = wanted || route
      const body = await request("/view" + (at ? "?route=" + encodeURIComponent(at) : ""))
      heard({ gen: body.gen, view: body.view })
      return { gen: body.gen, view: body.view }
    },
    async act(action, payload, context) {
      const at = (context && context.route) || route
      const body = await request("/act", { method: "POST", body: JSON.stringify({ action, payload, route: at || undefined }) })
      gen = Math.max(gen, body.gen)
      if (route && body.result.ok) follow(body.result.route)
      return { gen: body.gen, result: body.result, view: body.view }
    },
    subscribe(listener) {
      listeners.add(listener)
      const known = last
      if (known) {
        queueMicrotask(() => {
          if (listeners.has(listener) && last === known) listener(known)
        })
      }
      return () => {
        listeners.delete(listener)
      }
    },
  }
  Object.defineProperty(window, "__babavossScreen", { value: Object.freeze(screen) })
  window.addEventListener("keydown", (event) => {
    const key = (event.key || "").toLowerCase()
    const isK = key === "k" || (event.code === "KeyK" && !/^[a-z]$/.test(key))
    if (isK && event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey && window.parent && window.parent !== window) {
      event.preventDefault()
      window.parent.postMessage({ type: "babavoss:palette" }, "*")
    }
  })
  connect()
})()
