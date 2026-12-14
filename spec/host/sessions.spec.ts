// The sessions as the page lists them: newest first, the long asleep apart as older, found by name or project, each at
// its address; and where the front door sends a request by its path.
import { expect, it } from "bun:test"
import { FRONT_ROUTE } from "../../framework/core/session.ts"
import { opens, referred, routed } from "../../framework/host/src/front.ts"
import { mounted } from "../../framework/host/src/hosting.ts"
import { OLD_MS, addressOf, ago, matching, ordered, type SessionRow } from "../../framework/host/ui/sessions.ts"

const NOW = 1_800_000_000_000
const row = (name: string, over: Partial<SessionRow> = {}): SessionRow => ({ name, said: name, awake: false, active: NOW, ...over })

it("orders sessions by last activity and sets apart those asleep for long, leaving none out", () => {
  const rows = [
    row("old", { active: NOW - OLD_MS }),
    row("quiet", { active: NOW - 60_000 }),
    row("latest"),
    row("old-and-awake", { active: NOW - OLD_MS * 2, awake: true }),
  ]
  const { recent, older } = ordered(rows, NOW)

  expect(recent.map((r) => r.name)).toEqual(["latest", "quiet", "old-and-awake"])
  expect(older.map((r) => r.name)).toEqual(["old"])
})

it("finds a session by every word asked, in its name or its project", () => {
  const rows = [row("katla-frostveil", { said: "Katla Frostveil", project: "babavoss" }), row("torin-skald", { said: "Torin Skald", project: "site" })]

  expect(matching(rows, "").length).toBe(2)
  expect(matching(rows, "katla baba").map((r) => r.name)).toEqual(["katla-frostveil"])
  expect(matching(rows, "SITE").map((r) => r.name)).toEqual(["torin-skald"])
  expect(matching(rows, "katla site")).toEqual([])
})

it("says shortly how long ago a session was active, and gives its address", () => {
  expect([ago(NOW, NOW), ago(NOW - 5 * 60_000, NOW), ago(NOW - 3 * 3_600_000, NOW), ago(NOW - 49 * 3_600_000, NOW), ago(0, NOW)]).toEqual([
    "now",
    "5 min ago",
    "3 h ago",
    "2 d ago",
    "",
  ])
  expect(addressOf("katla-frostveil")).toBe("/katla-frostveil/")
})

it("sends a request by its path: its own page and paths, a session by its name, or a path at the root that names none", () => {
  expect(routed("/")).toEqual({ to: "index" })
  expect(routed("/?x=1")).toEqual({ to: "index" })
  expect(routed(`${FRONT_ROUTE}/sessions`)).toEqual({ to: "front", path: "/sessions" })
  expect(routed(`${FRONT_ROUTE}/_/app.js`)).toEqual({ to: "front", path: "/_/app.js" })
  expect(routed("/katla-frostveil")).toEqual({ to: "session", name: "katla-frostveil" })
  expect(routed("/katla-frostveil/_s/canvas/?q=1")).toEqual({ to: "session", name: "katla-frostveil" })
  expect(routed("/_/settings.json")).toEqual({ to: "stray", path: "/_/settings.json" })
  expect(routed("/_s/canvas/_/events")).toEqual({ to: "stray", path: "/_s/canvas/_/events" })
  expect(routed("/Not_A_Name")).toEqual({ to: "nothing" })
})

it("takes a stray request for the session its Referer's address is under", () => {
  expect(referred("http://127.0.0.1:8677/katla-frostveil/_s/canvas/")).toBe("katla-frostveil")
  expect(referred("http://127.0.0.1:8677/")).toBeUndefined()
  expect(referred(`http://127.0.0.1:8677${FRONT_ROUTE}/sessions`)).toBeUndefined()
  expect(referred("not a url")).toBeUndefined()
  expect(referred(undefined)).toBeUndefined()
})

it("wakes a sleeping session for a navigation of the tab only, never for what a page asks by itself", () => {
  const navigation = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }

  expect(opens({ method: "GET", headers: navigation })).toBe(true)
  expect(opens({ method: "POST", headers: navigation })).toBe(false)
  expect(opens({ method: "GET", headers: { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" } })).toBe(false)
  expect(opens({ method: "GET", headers: { "sec-fetch-mode": "cors", "sec-fetch-dest": "empty", accept: "text/html" } })).toBe(false)
  expect(opens({ method: "GET", headers: { accept: "text/event-stream" } })).toBe(false)
})

it("names a page's own files below its mount, and leaves the page as built where it has none", () => {
  const html = `<link rel="stylesheet" href="/_/a.css"><script type="module" src="/_/chunk.js"></script><a href="/elsewhere">x</a>`

  expect(mounted(html, "/katla-frostveil")).toBe(
    `<link rel="stylesheet" href="/katla-frostveil/_/a.css"><script type="module" src="/katla-frostveil/_/chunk.js"></script><a href="/elsewhere">x</a>`
  )
  expect(mounted(html, undefined)).toBe(html)
})
