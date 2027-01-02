// Exercise publishing, validation and identity without running a browser or touching the project snapshots.
import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { shownSteps } from "../skills/voss-face/babas/face/agenda.ts"
import { fit, preferredHeight } from "../skills/voss-face/babas/face/layout.ts"
import {
  agenda,
  baba,
  collection,
  deck,
  diagram,
  face,
  group,
  members,
  metric,
  progress,
  readCanvas,
  readSource,
  source,
  status,
  text,
  timeline,
  viewport,
} from "../skills/voss-face/face.ts"
import type { Step, Widget } from "../skills/voss-face/face.ts"

const roots: string[] = []

test("the present belongs to an actual milestone and can move independently of the rest of the board", () => {
  const here = face("work", project())
  const steps = [{ label: "Read" }, { label: "Edit" }, { label: "Review" }]
  const path = (current: number) => timeline("path", steps, { rail: true, current })
  const reading = metric("files", 7)
  here.compose(path(0), reading)
  const next = here.update("path", path(1))
  expect(next.widgets).toEqual([path(1), reading])
  for (const index of [-1, 0.5, 3]) expect(() => here.update("path", path(index))).toThrow()
  expect(() => readCanvas({ ...next, widgets: [{ ...path(1), rail: "yes" }] }, "work")).toThrow()
  expect(here.read()).toEqual(next)
})

test("a narrow rail stays beside each page or takes the first page when there is no room", () => {
  const rail = timeline("path", [{ label: "Work" }], { rail: true, current: 0 })
  const full = { minHeight: 300, span: 4 }
  const widgets = [text("a", "One", full), rail, text("b", "Two", full)]
  const box = { width: 1120, height: 400 }
  const wide = fit(widgets, box)
  expect(wide).toHaveLength(2)
  for (const [i, id] of ["a", "b"].entries()) {
    const sheet = wide[i]!
    const column = sheet.get("path")!
    expect(column.x).toBe(0)
    expect(column.width).toBeLessThan(box.width / 3)
    expect(column.height).toBe(box.height)
    expect(sheet.get(id)).toEqual({ x: column.width, y: 0, width: box.width - column.width, height: box.height })
    expect(sheet.keys().next().value).toBe(id)
  }
  const slim = fit(widgets, { width: 308, height: 380 })
  expect(slim.map((s) => Array.from(s.keys()))).toEqual([["path"], ["a"], ["b"]])
  // A short one leaves the rest of that page to the others.
  const short = fit([text("a", "One"), rail], { width: 308, height: 400 })
  expect(short.map((s) => Array.from(s.keys()))).toEqual([["path", "a"]])
  expect(fit([rail], box)[0]!.get("path")).toEqual({ ...box, x: 0, y: 0 })
})

test("rows keep the height of their content, show what a list hides, then leave the rest in one place", () => {
  const box = { width: 600, height: 1000 }
  const short = { ...collectionOf("short", 3), span: 2 }
  const long = { ...collectionOf("long", 12), span: 2 }
  const end = { ...collectionOf("end", 2), span: 2 }
  const heights = (...widgets: Widget[]) => fit(widgets, box).map((s) => [...s.values()].map((c) => c.height))
  const [[a, b, c]] = heights(short, long, end) as [[number, number, number]]
  expect(a).toBe(preferredHeight(short, box.width))
  expect(b).toBe(preferredHeight(long, box.width, Infinity))
  expect(c).toBe(box.height - a - b)
  for (const app of [baba("app", "/atlas/lesson", { span: 2 }), diagram("map", "flowchart LR", { span: 2 })]) {
    const [[above, work, below]] = heights(short, app, end) as [[number, number, number]]
    expect(above).toBe(a)
    expect(below).toBe(preferredHeight(end, box.width))
    expect(work).toBe(box.height - above - below)
  }
})

test("a named canvas and its live viewport survive partial changes", () => {
  const here = face("thread", project())
  here.compose("Build", viewport("size"), source("jobs"))
  here.update("jobs", metric("jobs", 3))
  expect(here.read()?.title).toBe("Build")
  expect(here.focus("size").widgets[0]).toEqual(viewport("size"))
})

test("packing covers each page exactly, with no overlapping, missing or offscreen widgets", () => {
  for (const width of [240, 308, 378, 388, 540, 708, 832, 1060, 1268, 1800]) {
    for (const height of [110, 220, 303, 420, 480, 699, 740, 1000]) {
      for (let count = 1; count <= 16; count++) {
        const widgets = Array.from({ length: count }, (_, i) =>
          text(String(i), "Work", {
            span: i % 5 === 4 ? 2 : 1,
            priority: i === count - 1 ? 1 : 0,
            minWidth: i % 4 === 2 ? 350 : 1,
            minHeight: i % 6 === 5 ? 930 : 120,
          })
        )
        const sheets = fit(widgets, { width, height })
        const ids = sheets.flatMap((s) => Array.from(s.keys()))
        expect(ids[0]).toBe(String(count - 1))
        expect(ids.sort()).toEqual(widgets.map((w) => w.id).sort())
        for (const sheet of sheets) {
          const cells = [...sheet.values()]
          expect(cells.reduce((area, c) => area + c.width * c.height, 0)).toBe(width * height)
          for (const [i, c] of cells.entries()) {
            expect(
              c.width > 0 && c.height > 0 && c.x >= 0 && c.y >= 0 && c.x + c.width <= width && c.y + c.height <= height
            ).toBe(true)
            for (const other of cells.slice(i + 1)) {
              expect(
                c.x + c.width <= other.x ||
                  other.x + other.width <= c.x ||
                  c.y + c.height <= other.y ||
                  other.y + other.height <= c.y
              ).toBe(true)
            }
          }
        }
      }
    }
  }
})
function collectionOf(id: string, count: number) {
  return collection(
    id,
    Array.from({ length: count }, (_, i) => ({ label: "Row " + i }))
  )
}

function project() {
  const root = mkdtempSync(join(tmpdir(), "voss-face-test-"))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

test("compositions retain identity, partial edits and focus follow children", () => {
  const root = project()
  const a = face("thread-A", root)
  const lesson = baba("lesson", "/atlas@branch/lesson?part=1", { life: "keep" })
  expect(a.read()).toBeNull()
  a.compose(
    text("aside", "Before"),
    deck("views", [lesson, text("other", "Next")]),
    status("now", "Reading", { life: "turn" })
  )
  a.focus("lesson")
  expect(a.read()?.widgets.length).toBe(3)
  const changed = face("thread-A", root).update("aside", "After")
  expect(changed.revision).toBe(3)
  expect(changed.focus).toBe("lesson")
  expect(changed.widgets[0]).toEqual(text("aside", "After"))
  expect(members(changed.widgets).map((w) => w.id)).toEqual(["aside", "views", "lesson", "other"])
  expect(a.compose(metric("checks", 3)).widgets).toEqual([metric("checks", 3), deck("views", [lesson])])
  a.focus("lesson")
  expect(a.dismiss("lesson").focus).toBeUndefined()
  expect(a.read()?.widgets).toEqual([metric("checks", 3)])
  expect(face("thread-B", root).read()).toBeNull()
})

test("retained items can move or be replaced without duplication", () => {
  const a = face("demo", project())
  a.compose(group("one", [text("a", "One"), text("b", "Two")], { life: "keep" }))
  expect(a.compose(text("b", "Three")).widgets).toEqual([
    text("b", "Three"),
    group("one", [text("a", "One")], { life: "keep" }),
  ])
  expect(a.compose(text("one", "New")).widgets).toEqual([text("one", "New")])
})

test("source publications are scoped separately and do not rewrite a composition", () => {
  const root = project()
  const a = face("demo", root)
  const first = a.compose(source("n"))
  const value = progress("n", 0.9)
  a.publish(value)
  expect(a.read()).toEqual(first)
  const doc = JSON.parse(readFileSync(join(root, ".local/threads/demo/n.json"), "utf8"))
  expect(readSource(doc, "n")).toEqual(value)
  expect(() => readSource(doc, "other")).toThrow()
  // The composition has a name of its own in the folder.
  expect(() => a.publish(progress("face", 1))).toThrow()
  expect(() => a.compose(source("face"))).toThrow()
})

test("what a thread keeps outlives its compositions and stays in its own folder", () => {
  const root = project()
  const a = face("demo", root)
  expect(a.recall("notes")).toBeNull()
  a.keep("notes", { tried: ["dagre"] })
  a.compose(text("now", "Other work"))
  expect(face("demo", root).recall("notes")).toEqual({ tried: ["dagre"] })
  expect(face("other", root).recall("notes")).toBeNull()
  for (const name of ["face", "../notes", "a/b", ""]) expect(() => a.keep(name, {})).toThrow()
})

const plan: Step[] = [
  { id: "read", label: "Read" },
  {
    id: "build",
    label: "Build",
    steps: [
      { id: "host", label: "Host" },
      { id: "ui", label: "UI", detail: "In two palettes" },
    ],
  },
  { id: "ship", label: "Ship", steps: [{ id: "docs", label: "Docs" }] },
]

test("the steps of an agenda move on their own, and the phase at work opens", () => {
  const a = face("demo", project())
  a.compose(source("plan"))
  expect(() => a.steps("plan", { host: "done" })).toThrow()
  a.publish(agenda("plan", plan))
  a.steps("plan", { read: "done", host: "done", ui: { state: "now", detail: "In one palette" } })
  const saved = readSource(a.recall("plan"), "plan")
  if (saved.kind !== "agenda") throw Error("Expected an agenda")
  const shown = shownSteps(saved.steps)
  expect(shown.map((p) => [p.step.state, p.step.count, p.steps.map((s) => s.id)])).toEqual([
    ["done", undefined, []],
    ["now", "1/2", ["host", "ui"]],
    [undefined, "0/1", []],
  ])
  expect(shown[1]!.steps[1]!.detail).toBe("In one palette")
  expect(shownSteps(saved.steps, true)[2]!.steps).toHaveLength(1)
  a.steps("plan", { ui: null })
  const next = readSource(a.recall("plan"), "plan")
  expect(next.kind === "agenda" && shownSteps(next.steps).map((p) => p.step.state)).toEqual([
    "done",
    undefined,
    undefined,
  ])
  // A phase has no state of its own, and a repeated ID would move two steps.
  expect(() => a.steps("plan", { build: "done" })).toThrow()
  expect(() => a.steps("plan", { missing: "done" })).toThrow()
  expect(() => a.publish(agenda("plan", [...plan, { id: "host", label: "Again" }]))).toThrow()
  expect(readSource(a.recall("plan"), "plan")).toEqual(next)
})

test("a row can lead to a view or a web page, and nowhere else", () => {
  const a = face("demo", project())
  const row = (url: string) => collection("links", [{ label: "Here", url }])
  for (const url of ["/asombro/dimas?turn=traje", "https://example.com/pull/1", "http://127.0.0.1:4101/"])
    a.compose(row(url))
  for (const url of ["javascript:alert(1)", "//example.com", "file:///etc/hosts", "https://", ""])
    expect(() => a.compose(row(url))).toThrow()
})

test("a face knows its thread and its address", () => {
  const before = process.env.T3CODE_THREAD_ID
  try {
    process.env.T3CODE_THREAD_ID = "one"
    const root = join(project(), "atlas")
    mkdirSync(root)
    expect(face(undefined, root).url).toBe("/atlas/face?thread=one")
    delete process.env.T3CODE_THREAD_ID
    expect(() => face(undefined, root)).toThrow()
  } finally {
    if (before !== undefined) process.env.T3CODE_THREAD_ID = before
  }
})

test("bad edits cannot replace the last valid revision or escape the project", () => {
  const root = project()
  const a = face("example", root)
  const saved = a.compose(text("note", "A thought"))
  for (const name of ["", "../elsewhere", "a/b", "a".repeat(81)]) expect(() => face(name, root)).toThrow()
  for (const url of [
    "https://other.invalid/app",
    "//other/app",
    "/home",
    "/_/app",
    "/project/../file",
    "/one/two#page",
    "/test/app\\bad",
  ])
    expect(() => a.compose(baba("bad", url))).toThrow()
  expect(() => a.compose(group("one", [text("id", "a")]), text("id", "b"))).toThrow()
  expect(() => a.compose(progress("bad", NaN))).toThrow()
  expect(() => a.compose(text("huge", "a".repeat(1 << 20)))).toThrow()
  expect(() => a.focus("missing")).toThrow()
  expect(() => a.update("note", text("different", "a"))).toThrow()
  expect(() => readCanvas(saved, "another")).toThrow()
  expect(a.read()).toEqual(saved)
  writeFileSync(join(root, ".local/threads/example/face.json.pending"), "Writing")
  expect(() => a.dismiss("note")).toThrow()
  expect(a.read()).toEqual(saved)
  const linked = project()
  symlinkSync(root, join(linked, ".local"))
  expect(() => face("sample", linked)).toThrow()
})
