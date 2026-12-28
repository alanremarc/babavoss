// The trusted HUD owns navigation, storage routing, personal context and sends.
const $ = (s) => document.querySelector(s)
const node = (tag, text, cls) => {
  const n = document.createElement(tag)
  if (text) n.textContent = text
  if (cls) n.className = cls
  return n
}
const button = (text, fn, cls) => {
  const b = node("button", text, cls)
  b.onclick = async () => {
    b.disabled = true
    try {
      await fn()
    } catch (e) {
      notify(e.message)
    } finally {
      b.disabled = false
    }
  }
  return b
}
const link = (url, text, cls) => {
  const a = node("a", text, cls)
  a.href = url
  return a
}
const surface = $("#surface"),
  side = $("#side")
const here = () => location.pathname + location.search
let timer,
  apps,
  rows,
  doc,
  port,
  generation = 0,
  info = {},
  lastVisit,
  dirty = false
const locks = new BroadcastChannel("voss-lock")
function locked() {
  dirty = false
  port?.close()
  surface.replaceChildren()
  side.replaceChildren()
  location.replace("/")
}
locks.onmessage = locked
window.addEventListener("pageshow", (e) => {
  if (e.persisted) location.reload()
})
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault()
    e.returnValue = true
  }
})
function notify(text) {
  $("#notice").textContent = text
  $("#notice").hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($("#notice").hidden = true), 4000)
}
async function request(path, data, auth) {
  const headers = { "X-Voss": "1", "Content-Type": "application/json" }
  if (auth) headers.Authorization = "Bearer " + auth
  const res = await fetch(path, { method: data ? "POST" : "GET", headers, body: JSON.stringify(data) })
  if (res.status === 401) {
    $("#shell").hidden = true
    $("#login").hidden = false
    if (path === "/api/apps") return null
  }
  if (!res.ok) throw new Error(await res.text())
  return res.status === 204 ? true : res.json()
}
const run = (op, params = {}) => request("/api/run", { op, url: here(), ...params })
const entries = (kind) => rows.filter((r) => r.kind === kind)
const record = (kind, url) => entries(kind).find((r) => r.key === url)
const lookup = (path) => apps.find((a) => "/b/" + a.id === path)
const current = () => lookup(location.pathname)
const frame = (q = new URLSearchParams(location.search)) => {
  return Object.fromEntries([...new Set(q.keys())].map((k) => [k, q.getAll(k).length === 1 ? q.get(k) : q.getAll(k)]))
}
function frameChanged() {
  generation++
  info = {}
  $("#signals").hidden = true
  document.title = $("#label").textContent = current().title
  port?.postMessage({ frame: frame(), generation })
  const url = here()
  clearTimeout(lastVisit)
  lastVisit = setTimeout(async () => {
    try {
      await run("visit", { url, title: info.title || current().title })
      const last = record("observation", url)
      if (last && here() === url && !document.hidden) await run("seen", { url, value: last.value })
    } catch (e) {
      notify(e.message)
    }
  }, 300)
}
function update(patch, replace) {
  const url = new URL(location.href)
  for (const [k, v] of Object.entries(patch)) {
    const values = Array.isArray(v) ? v : [v]
    if (v !== null && (!values.length || values.some((x) => typeof x !== "string"))) throw Error("Invalid frame field")
    url.searchParams.delete(k)
    if (v !== null) for (const s of values) url.searchParams.append(k, s)
  }
  if (url.href.length > 8192) throw Error("Framing is too long")
  const canonical = (f) => JSON.stringify(Object.entries(f).sort(([a], [b]) => a.localeCompare(b)))
  if (canonical(frame()) === canonical(frame(url.searchParams))) return
  history[replace ? "replaceState" : "pushState"](null, "", url)
  frameChanged()
}
function navigate(url) {
  const next = new URL(url, location.href)
  if (next.origin !== location.origin || !lookup(next.pathname)) throw Error("Unknown baba")
  location.assign(next.pathname + next.search)
}
async function bridge(m) {
  switch (m.op) {
    case "dirty":
      dirty = m.value === true
      return true
    case "update":
      return update(m.patch, m.replace)
    case "describe":
      if (m.generation !== generation) return false
      info = m.value
      $("#signals").hidden = !Array.isArray(info.attention) || !info.attention.length
      if (typeof info.title === "string") document.title = $("#label").textContent = info.title.slice(0, 200)
      return true
    case "open":
      return navigate(m.url)
    case "ask":
      return ask(String(m.message || ""))
    case "storage.get":
    case "storage.set":
      return run(m.op, { name: m.name, value: m.value })
    case "read":
    case "write":
      if ((m.name === "save") !== (m.op === "write")) throw Error("Invalid resource operation")
      return run("resource", { name: m.name, value: m.value })
    default:
      throw Error("Unknown SDK operation")
  }
}
window.addEventListener("message", (e) => {
  if (!doc || e.source !== doc.contentWindow || port || e.data !== "voss:connect" || !e.ports[0]) return
  port = e.ports[0]
  port.onmessage = async ({ data }) => {
    try {
      port.postMessage({ id: data.id, value: await bridge(data) })
    } catch (e) {
      port.postMessage({ id: data.id, error: e.message })
    }
  }
  frameChanged()
})
window.onpopstate = () => {
  if (doc && current()) frameChanged()
}

function panel(title) {
  const body = node("div", "", "stack")
  const bar = node("div", "", "bar")
  bar.append(
    node("h2", title, "grow"),
    button("Close", () => (side.hidden = true), "ghost")
  )
  body.append(bar)
  side.replaceChildren(body)
  side.hidden = false
  return body
}
async function browse() {
  const body = panel("Browse")
  rows = await run("library")
  for (const a of apps) body.append(link("/b/" + a.id, a.title, "row"))
  if (entries("bookmark").length) body.append(node("div", "Saved views", "eyebrow"))
  for (const r of entries("bookmark")) body.append(link(r.key, r.value.title, "row"))
}
async function ask(question = "") {
  const url = here(),
    title = $("#label").textContent
  const body = panel("Ask T3")
  const context = node("textarea"),
    prompt = node("textarea")
  context.setAttribute("aria-label", "View context")
  prompt.setAttribute("aria-label", "Question")
  prompt.placeholder = "What would you like to ask?"
  prompt.value = question
  context.value = [title, info.context, info.resources ? JSON.stringify(info.resources) : ""].filter(Boolean).join("\n")
  const state = node("small", "Checking this project's threads…")
  body.append(node("div", "Captured view", "eyebrow"), link(url, url, "row"), context, prompt, state)
  try {
    const [threads, library] = await Promise.all([run("threads"), run("library")])
    const related = new Set(library.filter((r) => r.kind === "link" && r.value.url === url).map((r) => r.value.thread))
    const select = node("select")
    select.setAttribute("aria-label", "Destination")
    select.append(new Option("Start a new thread", ""))
    for (const t of threads) {
      const label = t.title + " · " + (t.waitingForInput ? "Waiting" : t.status)
      select.append(new Option(label, t.threadId))
      if (related.has(t.threadId)) {
        const a = /^https:\/\//.test(t.link) ? link(t.link, "Linked · " + label) : node("small", "Linked · " + label)
        a.target = "_blank"
        a.rel = "noopener noreferrer"
        body.append(a)
      }
    }
    state.textContent = "The question, context above and captured URL will be sent together."
    const attach = button(
      "Link without sending",
      async () => {
        await run("link", { url, title, thread: select.value })
        state.textContent = "Linked to this view. No message sent."
        related.add(select.value)
        attach.hidden = true
      },
      "ghost"
    )
    attach.hidden = true
    select.onchange = () => {
      attach.hidden = !select.value || related.has(select.value)
    }
    body.append(
      select,
      attach,
      button(
        "Send to T3",
        async () => {
          if (!prompt.value.trim()) return prompt.focus()
          const answer = await run("send", {
            url,
            title,
            thread: select.value,
            message: prompt.value + "\n\n" + context.value,
          })
          if (answer)
            body.replaceChildren(
              node("h2", "Sent to T3"),
              button("Close", () => (side.hidden = true))
            )
        },
        "primary"
      )
    )
  } catch (e) {
    state.textContent = e.message + ". Copy the view link instead."
  }
}
async function showActivity(root) {
  const links = entries("link")
  if (!links.length) return
  const byID = new Map(links.map((r) => [r.value.thread, r.value.url]))
  try {
    const threads = await run("threads")
    if (!root.isConnected) return
    const active = threads.filter((t) => byID.has(t.threadId) && (t.waitingForInput || t.status === "running"))
    if (active.length) root.append(node("h2", "Linked activity"))
    for (const t of active)
      root.append(link(byID.get(t.threadId), (t.waitingForInput ? "Waiting · " : "Running · ") + t.title))
  } catch {
    root.append(node("small", "T3 activity unavailable"))
  }
}
function home(filter = "all") {
  const page = node("div", "", "wrap stack")
  page.append(node("p", "Personal workspace", "eyebrow"), node("h1", "Where to next?"))
  const grid = node("div", "", "grid")
  for (const [i, a] of apps.entries()) {
    const card = link("/b/" + a.id, "", "tile")
    card.append(
      node("div", String(i + 1).padStart(2, "0") + " / " + a.id.split("/")[0], "eyebrow"),
      node("h2", a.title),
      node("p", a.detail, "muted")
    )
    grid.append(card)
  }
  page.append(grid)
  const tabs = node("div", "", "bar actions")
  for (const [key, label] of [
    ["all", "Saved views"],
    ["attention", "Needs attention"],
    ["unseen", "Changed"],
    ["recent", "History"],
  ])
    tabs.append(button(label, () => home(key), filter === key ? "active" : "ghost"))
  page.append(tabs)
  const grouped = new Map()
  for (const r of entries(filter === "recent" ? "visit" : "bookmark")) {
    const url = r.key,
      obs = record("observation", url),
      stale = record("stale", url)
    const changed = obs && JSON.stringify(obs.value) !== JSON.stringify(record("seen", url)?.value)
    const signals = obs?.value.attention || []
    if ((filter === "attention" && !signals.length) || (filter === "unseen" && !changed)) continue
    const group = r.value.collection || (filter === "recent" ? "Recent" : "Bookmarks")
    if (!grouped.has(group)) grouped.set(group, node("section", "", "stack"))
    const item = node("div", "", "box stack"),
      head = node("div", "", "bar")
    head.append(link(url, r.value.title, "grow"))
    if (changed) head.append(node("small", "Changed", "tag"))
    if (filter !== "recent") {
      if (lookup(url.split("?")[0])?.observer)
        head.append(
          button("Refresh", async () => {
            try {
              await run("observe", { url })
            } finally {
              rows = await run("library")
              home(filter)
            }
          })
        )
      head.append(
        button(
          "Remove",
          async () => {
            await run("forget", { url })
            rows = await run("library")
            home(filter)
          },
          "ghost"
        )
      )
    }
    item.append(head)
    if (stale) item.append(node("small", "Stale · " + stale.value, "error"))
    if (obs) item.append(node("small", obs.value.title + " · " + new Date(obs.stamp).toLocaleString()))
    for (const s of signals) item.append(link(s.url, s.reason))
    grouped.get(group).append(item)
  }
  if (!grouped.size)
    page.append(
      node(
        "p",
        filter === "all" ? "Open an instrument and save a view to keep a question here." : "Nothing here yet.",
        "muted"
      )
    )
  for (const [name, group] of grouped) page.append(node("h2", name), group)
  surface.replaceChildren(page)
  showActivity(page)
}
async function start() {
  port?.close()
  port = undefined
  doc = undefined
  surface.replaceChildren()
  side.replaceChildren()
  side.hidden = true
  apps = await request("/api/apps")
  if (!apps) return
  rows = await run("library")
  $("#shell").hidden = false
  $("#login").hidden = true
  const app = current()
  for (const id of ["copy", "save", "ask"]) $("#" + id).hidden = !app
  if (!app) {
    if (location.pathname !== "/") surface.append(node("div", "This baba is unavailable in this scope.", "box"))
    else home()
    return
  }
  $("#label").textContent = app.title
  doc = node("iframe")
  doc.title = app.title
  doc.sandbox = "allow-scripts allow-popups allow-popups-to-escape-sandbox"
  doc.src = app.src
  surface.replaceChildren(doc)
}
let approval
function accessError(message) {
  $("#accessError").textContent = message
  $("#accessError").hidden = !message
}
$("#access").onclick = async () => {
  if (approval) return
  const controller = new AbortController()
  approval = controller
  const digits = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000
  const number = String(digits).padStart(6, "0")
  $("#number").textContent = number
  $("#access").hidden = $("#fallback").hidden = true
  $("#pending").hidden = $("#stop").hidden = false
  $("#token").value = ""
  accessError("")
  try {
    const response = await fetch("/access", {
      method: "POST",
      headers: { "X-Voss": "1", "X-Voss-Request": number },
      signal: controller.signal,
    })
    if (!response.ok) throw Error(await response.text())
    await start()
  } catch (e) {
    if (!controller.signal.aborted) accessError(e.message)
  } finally {
    approval = undefined
    $("#access").hidden = $("#fallback").hidden = false
    $("#pending").hidden = $("#stop").hidden = true
    $("#number").textContent = ""
  }
}
$("#stop").onclick = () => approval?.abort()
window.addEventListener("pagehide", () => approval?.abort())
$("#fallback form").onsubmit = async (e) => {
  e.preventDefault()
  const token = $("#token").value.trim()
  $("#token").value = ""
  accessError("")
  if (!token || approval) return
  try {
    await request("/login", {}, token)
    await start()
  } catch (e) {
    accessError(e.message)
  }
}
$("#lock").onclick = async () => {
  if (dirty && !confirm("Discard unsaved changes and lock this workspace?")) return
  await request("/logout", {})
  locks.postMessage("lock")
  locked()
}
$("#signals").onclick = () => {
  const body = panel("Needs attention")
  for (const signal of info.attention) body.append(button(signal.reason, () => navigate(signal.url)))
}
$("#switch").onclick = browse
$("#ask").onclick = () => ask()
$("#copy").onclick = async () => {
  await navigator.clipboard.writeText(location.href)
  notify("Link copied")
}
$("#save").onclick = () => {
  const r = record("bookmark", here())
  $("#name").value = r?.value.title || $("#label").textContent
  $("#group").value = r?.value.collection || ""
  $("#bookmark").showModal()
}
$("#bookmark form").onsubmit = async (e) => {
  e.preventDefault()
  await run("bookmark", { title: $("#name").value, collection: $("#group").value })
  rows = await run("library")
  $("#bookmark").close()
  notify("View saved")
}
$("#cancel").onclick = () => $("#bookmark").close()
window.onunhandledrejection = (e) => notify(e.reason.message)
start()
