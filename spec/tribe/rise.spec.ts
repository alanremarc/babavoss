// Stories for a face rising from the control an agent used: where the tab a call landed in is shown, the page visible and a
// control in view names the action called, the face rises from it instead of the face on the tab. Only what was given
// matches; anything less sure leaves the tab's face. One face per control and actor in a while, two at once on a tab, and
// none for the person's own action or a refused call.
import { expect, it } from "bun:test"
import { actMark } from "../../framework/ui/act.ts"
import { anchorOf, landed, LIFE, matched, ONCE_IN, type Called, type Control, type Risen } from "../../framework/tribe/ui/rise.ts"

const TAB = "/files"
const ROOT = "agent:s"
const row = (path: string, inView = true): Control => ({ mark: actMark("/", "open", { path }), inView })
const rows = [row("/a/one.ts"), row("/a/two.ts"), row("/a/three.ts")]
const call = (handle: string, args: Called["args"], extra: Partial<Called> = {}): Called => ({ tab: TAB, route: "/", handle, args, actor: ROOT, ...extra })
const shownPage = (controls: readonly Control[] = rows) => ({ shown: TAB, visible: true, controls })

it("a call names the one row it acted on: the face rises from that row, not another on the same route", () => {
  const outcome = landed([], call("open", { path: "/a/two.ts" }), shownPage(), 0)

  expect(outcome.kind).toBe("rise")
  expect(outcome.kind === "rise" && outcome.index).toBe(1)
  expect(outcome.kind === "rise" && outcome.risen).toEqual([{ tab: TAB, mark: rows[1]!.mark, name: "root", at: 0 }])
})

it("an agent's text arguments match the numbers and yeses a page wrote", () => {
  const controls = [{ mark: actMark("/items/3", "mark", { id: 3, read: true }), inView: true }]

  expect(matched(controls, { route: "/items/3", handle: "mark", args: { id: "3", read: "true" } })).toBe(0)
  expect(matched(controls, { route: "/items/3", handle: "mark", args: { id: 3, read: true } })).toBe(0)
  expect(matched(controls, { route: "/items/3", handle: "mark", args: { id: "4", read: "true" } })).toBeUndefined()
})

it("a call with an input the caller chose, or with less than the mark carries, matches no control: the tab's face shows", () => {
  const controls = [{ mark: actMark("/", "rename", { id: 3 }), inView: true }, ...rows]

  expect(landed([], call("rename", { id: 3, title: "free text" }), shownPage(controls), 0)).toEqual({ kind: "tab" })
  expect(landed([], call("open", {}), shownPage(), 0)).toEqual({ kind: "tab" })
  expect(landed([], call("open", { path: "/a/four.ts" }), shownPage(), 0)).toEqual({ kind: "tab" })
  expect(landed([], call("close", { path: "/a/one.ts" }), shownPage(), 0)).toEqual({ kind: "tab" })
  expect(landed([], call("open", { path: "/a/one.ts" }, { route: "/sub" }), shownPage(), 0)).toEqual({ kind: "tab" })
})

it("several controls name the call: the first in view; one out of view raises none, and with none in view the tab's face shows", () => {
  const twice = [row("/a/one.ts", false), row("/a/one.ts")]

  expect(matched(twice, { route: "/", handle: "open", args: { path: "/a/one.ts" } })).toBe(1)
  expect(landed([], call("open", { path: "/a/one.ts" }), shownPage([row("/a/one.ts", false)]), 0)).toEqual({ kind: "tab" })
})

it("only the tab shown, with the page visible, raises a face; elsewhere the tab's face shows", () => {
  expect(landed([], call("open", { path: "/a/one.ts" }), { ...shownPage(), shown: "/blast" }, 0)).toEqual({ kind: "tab" })
  expect(landed([], call("open", { path: "/a/one.ts" }), { ...shownPage(), visible: false }, 0)).toEqual({ kind: "tab" })
})

it("the person's own action and a refused call show no face, here or on the tab", () => {
  expect(landed([], call("open", { path: "/a/one.ts" }, { actor: "person" }), shownPage(), 0)).toEqual({ kind: "none" })
  expect(landed([], call("open", { path: "/a/one.ts" }, { refused: "no such file" }), shownPage(), 0)).toEqual({ kind: "none" })
})

it("one face per control and actor in a while: calls closer together raise none; another actor, or another control, does", () => {
  const first = landed([], call("open", { path: "/a/one.ts" }), shownPage(), 0)
  const risen = first.kind === "rise" ? first.risen : []

  expect(landed(risen, call("open", { path: "/a/one.ts" }), shownPage(), ONCE_IN - 1)).toEqual({ kind: "none" })
  expect(landed(risen, call("open", { path: "/a/one.ts" }), shownPage(), ONCE_IN).kind).toBe("rise")
  expect(landed(risen, call("open", { path: "/a/one.ts" }, { actor: "member:attacker" }), shownPage(), 10).kind).toBe("rise")
  expect(landed(risen, call("open", { path: "/a/two.ts" }), shownPage(), 10).kind).toBe("rise")
})

it("two faces rise on a tab at once; a third while both still rise shows on the tab, and rises once one is gone", () => {
  const two: Risen[] = [
    { tab: TAB, mark: rows[0]!.mark, name: "root", at: 0 },
    { tab: TAB, mark: rows[1]!.mark, name: "attacker", at: 100 },
  ]
  const third = call("open", { path: "/a/three.ts" }, { actor: "member:maintainer" })

  expect(landed(two, third, shownPage(), 200)).toEqual({ kind: "tab" })
  expect(landed(two, third, shownPage(), LIFE).kind).toBe("rise")
})

it("a face rises from the middle of a control's leading square: a row's over its icon, a button's at its centre", () => {
  expect(anchorOf({ x: 0, y: 100, width: 240, height: 24 })).toEqual({ x: 12, y: 112 })
  expect(anchorOf({ x: 10, y: 10, width: 28, height: 28 })).toEqual({ x: 24, y: 24 })
})
