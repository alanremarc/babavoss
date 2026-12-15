// Edit Mode layout X-Ray, route map, handle/fact extraction, iframe build error detection, and icon resolution specs.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { iconFor } from "../../framework/tribe/ui/icons.tsx"
import { inspectFrameError } from "../../framework/tribe/ui/iframe-tab.tsx"
import {
  deriveLayoutFormula,
  extractHandles,
  extractRouteMap,
  markFlag,
  pickTargetAtPoint,
  scanActMarks,
  scanLayoutNodes,
  stripHandles,
} from "../../framework/tribe/ui/layout-xray.ts"
import { handle } from "../../framework/core/surface/view.ts"
import { actMark } from "../../framework/ui/act.ts"

describe("edit mode layout X-Ray", () => {
  it("scans mounted data-baba-layout elements and derives a concise L1 -> L2 layout formula", () => {
    const fakeEl = (name: string, level: string, rect: { x: number; y: number; width: number; height: number }) => ({
      getAttribute: (attr: string) => (attr === "data-baba-layout" ? name : attr === "data-baba-layout-level" ? level : null),
      getBoundingClientRect: () => rect,
    })
    const doc = {
      querySelectorAll: (sel: string) => {
        expect(sel).toBe("[data-baba-layout]")

        return [
          fakeEl("Frame.Split", "L1", { x: 0, y: 0, width: 1000, height: 700 }),
          fakeEl("Sidebar.Tree", "L2", { x: 0, y: 0, width: 240, height: 700 }),
          fakeEl("Content.Prose", "L2", { x: 240, y: 36, width: 760, height: 664 }),
          fakeEl("Sidebar.Tree", "L2", { x: 0, y: 0, width: 0, height: 0 }),
        ]
      },
    } as unknown as Document

    const nodes = scanLayoutNodes(doc)

    expect(nodes).toHaveLength(4)
    expect(nodes[0]).toEqual({ id: "Frame.Split:0", name: "Frame.Split", level: "L1", rect: { x: 0, y: 0, width: 1000, height: 700 } })
    expect(nodes[3]!.rect).toBeUndefined()
    expect(deriveLayoutFormula(nodes)).toBe("Frame.Split → Sidebar.Tree + Content.Prose")
    expect(deriveLayoutFormula([])).toBe("Custom layout")
  })

  it("picks the smallest layout or widget target containing the cursor point", () => {
    const targets = [
      { name: "Frame.Split", rect: { x: 0, y: 0, width: 1000, height: 700 } },
      { name: "Content.Prose", rect: { x: 240, y: 36, width: 760, height: 664 } },
      { name: "Studio Wall", rect: { x: 300, y: 80, width: 400, height: 300 } },
    ]

    expect(pickTargetAtPoint(targets, 400, 120)?.name).toBe("Studio Wall")
    expect(pickTargetAtPoint(targets, 260, 50)?.name).toBe("Content.Prose")
    expect(pickTargetAtPoint(targets, 50, 50)?.name).toBe("Frame.Split")
    expect(pickTargetAtPoint(targets, 1200, 50)).toBeUndefined()
  })

  it("builds a live route map from declared routes and live `at` paths in the root view", () => {
    const rootView = {
      title: "Canvas",
      boards: [
        { at: "/boards/local/arch", title: "Architecture" },
        { at: "/boards/shared/overview/", title: "Overview" },
      ],
      create: { kind: "handle", name: "create", at: "/ignored-handle" },
    }
    const routes = extractRouteMap(rootView, ["/", "/boards/:source/:slug", "/settings"])

    expect(routes).toEqual([
      { path: "/", kind: "live" },
      { path: "/settings", kind: "live" },
      { path: "/boards/local/arch", kind: "live" },
      { path: "/boards/shared/overview", kind: "live" },
      { path: "/boards/:source/:slug", kind: "pattern" },
    ])
  })

  it("extracts offered handles and strips them cleanly from live facts", () => {
    const view = {
      title: "Files",
      count: 3,
      refresh: { kind: "handle", name: "refresh", description: "reload tree", open: {} },
      items: [{ name: "a.ts", open: { kind: "handle", name: "open", description: "open file", open: { line: "number" } } }],
    }

    expect(extractHandles(view)).toEqual([
      { name: "refresh", description: "reload tree", open: [] },
      { name: "open", description: "open file", open: ["line"] },
    ])
    expect(stripHandles(view)).toEqual({ title: "Files", count: 3, items: [{ name: "a.ts" }] })
  })
})

describe("edit mode flags a mark whose route does not offer its action", () => {
  const root = { files: [], refresh: handle("refresh", "Read again"), open: handle("open", "Open a file", {}, { path: "string" }) }
  const item = { id: 3, mark: handle("mark", "Mark it read", { id: 3 }) }
  const control = (mark: string, y = 8) => scanActMarks({
    defaultView: { innerWidth: 800, innerHeight: 600 },
    querySelectorAll: () => [{ getAttribute: () => mark, getBoundingClientRect: () => ({ x: 4, y, width: 200, height: 24 }) }],
  } as unknown as Document)[0]!

  it("scans each marked control with the action it names and its box", () => {
    expect(control(actMark("/", "open", { path: "/a.ts" }))).toEqual({
      id: `${actMark("/", "open", { path: "/a.ts" })}:0`,
      mark: actMark("/", "open", { path: "/a.ts" }),
      acted: { route: "/", handle: "open", args: { path: "/a.ts" } },
      rect: { x: 4, y: 8, width: 200, height: 24 },
      inView: true,
    })
  })

  it("says which controls lie in the page's window: only those are checked, so a thousand rows cost what the rows in view cost", () => {
    const mark = actMark("/items/3", "mark", { id: 3 })

    expect(control(mark, 599).inView).toBe(true)
    expect(control(mark, 600).inView).toBe(false)
    expect(control(mark, -24).inView).toBe(false)
    expect(control(mark, -23).inView).toBe(true)
  })

  it("counts a row its list has scrolled out of sight as out of view, and flags only the part of a row that shows", () => {
    const mark = actMark("/items/3", "mark", { id: 3 })
    const list = { getBoundingClientRect: () => ({ x: 0, y: 100, width: 800, height: 300 }), parentElement: null }
    const inList = (y: number) => scanActMarks({
      defaultView: { innerWidth: 800, innerHeight: 600, getComputedStyle: (el: unknown) => ({ overflowX: "visible", overflowY: el === list ? "auto" : "visible" }) },
      querySelectorAll: () => [{ getAttribute: () => mark, getBoundingClientRect: () => ({ x: 4, y, width: 200, height: 24 }), parentElement: list }],
    } as unknown as Document)[0]!

    expect(inList(50).inView).toBe(false)
    expect(inList(400).inView).toBe(false)
    expect(inList(200)).toMatchObject({ inView: true, rect: { x: 4, y: 200, width: 200, height: 24 } })
    expect(inList(90)).toMatchObject({ inView: true, rect: { x: 4, y: 100, width: 200, height: 14 } })
  })

  it("passes a mark its route offers, and says why one would be refused at the click", () => {
    expect(markFlag(control(actMark("/", "open", { path: "/a.ts" })), root)).toBeUndefined()
    expect(markFlag(control(actMark("/", "refresh")), root)).toBeUndefined()
    expect(markFlag(control(actMark("/items/3", "mark", { id: 3 })), item)).toBeUndefined()
    expect(markFlag(control(actMark("/", "opne", { path: "/a.ts" })), root)).toContain("opne")
    expect(markFlag(control(actMark("/items/3", "mark")), item)).toContain("is not offered at /items/3")
    expect(markFlag(control(actMark("/", "open", { path: 7 })), root)).toBe("open: path must be a string")
    expect(markFlag(control(actMark("/gone/1", "mark", { id: 1 })), null)).toBe("no view at /gone/1")
    expect(markFlag(control("open"), root)).toBe("open is not a mark act writes")
  })

  it("says nothing while the route's view is still being read", () => {
    expect(markFlag(control(actMark("/", "opne")), undefined)).toBeUndefined()
  })
})

describe("iframe build error detection and icons", () => {
  it("detects plain-text UI build errors and JSON proxy errors without flagging HTML pages", () => {
    const buildErrDoc = {
      contentType: "text/plain",
      body: { textContent: "BundlerError: failed to resolve ./missing.ts\n  at ui/index.tsx:4" },
    } as unknown as Document
    const jsonErrDoc = {
      contentType: "application/json",
      body: { textContent: JSON.stringify({ error: "surface crashed", stderr: "ReferenceError: x" }) },
    } as unknown as Document
    const okHtmlDoc = {
      contentType: "text/html",
      body: { textContent: "hello" },
    } as unknown as Document

    expect(inspectFrameError(buildErrDoc)).toEqual({
      title: "Surface UI failed to build",
      why: "BundlerError: failed to resolve ./missing.ts",
      stderr: "BundlerError: failed to resolve ./missing.ts\n  at ui/index.tsx:4",
    })
    expect(inspectFrameError(jsonErrDoc)).toEqual({
      title: "Surface failed to load",
      why: "surface crashed",
      stderr: "ReferenceError: x",
    })
    expect(inspectFrameError(okHtmlDoc)).toBeUndefined()
  })

  it("resolves expanded Lucide kebab names, inline SVG, and emoji while blocking unsafe SVG", () => {
    expect(renderToString(<>{iconFor("folder-tree")}</>)).toContain("lucide-folder-tree")
    expect(renderToString(<>{iconFor("file-code")}</>)).toContain("lucide-file-code")
    expect(renderToString(<>{iconFor("🚀")}</>)).toContain("🚀")
    expect(renderToString(<>{iconFor('<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>')}</>)).toContain("<circle")
    expect(renderToString(<>{iconFor('<svg onload="alert(1)"></svg>')}</>)).toContain("lucide-box")
  })
})
