// Unit and behavioral stories for imagine's boards (canvas v2 documents): declarative ViewNode tree & state-to-props resolution,
// custom TSX view compilation, spatial geometry/inference/diagnostics, disk persistence, the picker at / with links both ways,
// and agent CLI handles.
import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { story } from "babavoss/core"
import { scanBoards, scanCustomViews, writeBoard } from "../src/files.ts"
import {
  analyzeLayout,
  autoSizeFor,
  computeBounds,
  computeFrameBounds,
  computeRelativePlacement,
  connectorGeometry,
  findNearestFreeSlot,
  inferMove,
  inferResize,
  pushTrail,
  resolveAncestorTrail,
  snapRect,
  widgetsInMarquee,
  type SpatialEdge,
  type SpatialWidget,
} from "../src/spatial.ts"
import imagine from "../src/baba.ts"
import {
  evaluateWhen,
  readPath,
  resolveProps,
  sanitizeViewNode,
  STDLIB_VIEWS,
  unknownViewTypes,
  writePath,
  type ViewNode,
} from "../src/tree.ts"
import { compileCustomView } from "../src/views-compiler.ts"
import { BoardStateProvider, ViewTree, WidgetStateProvider } from "../ui/view-tree.tsx"

const widget = (partial: Partial<SpatialWidget> & Pick<SpatialWidget, "id" | "x" | "y" | "w" | "h">): SpatialWidget => ({
  chrome: "sheet",
  title: partial.id,
  tone: "neutral",
  z: 1,
  ...partial,
})

describe("declarative view tree & state engine", () => {
  test("reads and writes nested dot paths immutably while blocking prototype pollution", () => {
    const start: Record<string, unknown> = { tab: "both", nested: { sha: "abc" } }
    const updated = writePath(start, "nested.sha", "353e921")

    expect(readPath(start, "nested.sha")).toBe("abc")
    expect(readPath(updated, "nested.sha")).toBe("353e921")
    expect(writePath(start, "__proto__.polluted", true)).toBe(start)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test("resolves $, $board, and $widget bindings recursively inside props and arrays", () => {
    const widgetState = { mode: "after", localOnly: 42 }
    const boardState = { mode: "board-default", selected: { sha: "353e921" } }
    const resolved = resolveProps(
      {
        mode: { $: "mode" },
        boardMode: { $board: "mode" },
        sha: { $: "selected.sha" },
        nested: [{ val: { $widget: "localOnly" } }, "literal"],
      },
      widgetState,
      boardState,
    )

    expect(resolved).toEqual({
      mode: "after",
      boardMode: "board-default",
      sha: "353e921",
      nested: [{ val: 42 }, "literal"],
    })
  })

  test("evaluates declarative when conditions against widget and board state", () => {
    const wState = { mode: "before", count: 2, empty: "" }
    const bState = { selected: "353e921" }

    expect(evaluateWhen({ state: "mode", eq: "before" }, wState, bState)).toBe(true)
    expect(evaluateWhen({ state: "mode", neq: "before" }, wState, bState)).toBe(false)
    expect(evaluateWhen({ state: "board.selected", in: ["b160d11", "353e921"] }, wState, bState)).toBe(true)
    expect(evaluateWhen({ state: "count", truthy: true }, wState, bState)).toBe(true)
    expect(evaluateWhen({ state: "empty", falsy: true }, wState, bState)).toBe(true)
  })

  test("sanitizes ViewNode trees and flags unknown view types against stdlib + custom views", () => {
    const clean = sanitizeViewNode({
      type: "Stack",
      props: { gap: 12 },
      children: [
        { type: "Metric", props: { label: "Latency", value: "92ms" } },
        { type: "custom/ConnectionPool", props: { mode: { $: "mode" } } },
        { type: "NoSuchWidget" },
      ],
    })

    expect(clean?.type).toBe("Stack")
    expect(clean?.children).toHaveLength(3)
    expect(unknownViewTypes(clean!, new Set(["custom/ConnectionPool"]))).toEqual(["NoSuchWidget"])
    expect(STDLIB_VIEWS.length).toBeGreaterThanOrEqual(20)
  })
})

describe("spatial geometry engine", () => {
  test("snaps coordinates and dimensions to grid while respecting per-chrome minimums", () => {
    const snapped = snapRect({ x: 107, y: 53, w: 95, h: 42 }, 20, true, "sheet")

    expect(snapped.snapped).toBe(true)
    expect(snapped.rect).toEqual({ x: 100, y: 60, w: 120, h: 60 })

    const pill = snapRect({ x: 40, y: 40, w: 110, h: 40 }, 20, true, "sheet", "Pill")

    expect(pill.rect.h).toBe(40)
  })

  test("detects content overlaps while ignoring enclosing frames and reports straddling + crossings", () => {
    const widgets: SpatialWidget[] = [
      widget({ id: "zone", chrome: "frame", x: 0, y: 0, w: 460, h: 280, z: 0 }),
      widget({ id: "a", x: 40, y: 60, w: 200, h: 120, z: 1 }),
      widget({ id: "b", x: 180, y: 100, w: 200, h: 120, z: 2 }),
      widget({ id: "straddler", x: 420, y: 120, w: 140, h: 80, z: 3 }),
    ]
    const edges: SpatialEdge[] = [
      { id: "a->straddler", from: "a", to: "straddler", style: "solid", route: "curve" },
    ]
    const report = analyzeLayout(widgets, 20, edges)

    expect(report.overlapCount).toBe(1)
    expect(report.overlaps[0]).toMatchObject({ a: "a", b: "b", overlapX: 60, overlapY: 80 })
    expect(report.straddling).toEqual([{ element: "straddler", frame: "zone" }])
    expect(computeBounds(widgets)?.maxX).toBe(560)
  })

  test("finds nearest free slot and supports relative placement + snug frame fitting", () => {
    const a = widget({ id: "a", x: 40, y: 40, w: 240, h: 120 })
    const bSize = autoSizeFor({ type: "BarList", props: { items: [{ label: "a", value: 10 }, { label: "b", value: 5 }] } }, "sheet", "Churn", 20)
    const placed = computeRelativePlacement(bSize, "sheet", [a], { anchor: a, relation: "right", align: "start", gap: 40, grid: 20 })

    expect(placed.rect.x).toBe(320)
    expect(placed.rect.y).toBe(40)

    const b = widget({ id: "b", ...placed.rect })
    const frameRect = computeFrameBounds([a, b], 40, 20)

    expect(frameRect.x).toBeLessThanOrEqual(0)
    expect(frameRect.x + frameRect.w).toBeGreaterThanOrEqual(b.x + b.w + 40)

    const free = findNearestFreeSlot({ x: 40, y: 40, w: 200, h: 120 }, "sheet", [a], 20)

    expect(free.x !== 40 || free.y !== 40).toBe(true)
  })

  test("infers alignment edges, centers, equal gaps, rail locks, resize equality, and marquee hits", () => {
    const left = widget({ id: "left", x: 40, y: 100, w: 200, h: 120 })
    const right = widget({ id: "right", x: 520, y: 100, w: 200, h: 120 })
    const moved = inferMove({ x: 283, y: 103, w: 200, h: 120 }, { x: 260, y: 200, w: 200, h: 120 }, [left, right], {
      enabled: true,
      threshold: 8,
    })

    expect(moved.rect.x).toBe(280)
    expect(moved.rect.y).toBe(100)
    expect(moved.guides.some((g) => g.kind === "gap")).toBe(true)

    const locked = inferMove({ x: 180, y: 260, w: 200, h: 120 }, { x: 100, y: 100, w: 200, h: 120 }, [], {
      enabled: true,
      axisLock: "x",
    })

    expect(locked.rect.y).toBe(100)

    const resized = inferResize({ x: 40, y: 260, w: 196, h: 124 }, { x: 40, y: 260, w: 160, h: 100 }, [left], {
      enabled: true,
      threshold: 8,
      chrome: "sheet",
    })

    expect(resized.rect.w).toBe(200)
    expect(resized.rect.h).toBe(120)

    const hit = widgetsInMarquee({ x: 20, y: 80, w: 250, h: 160 }, [left, right])

    expect(hit).toEqual(["left"])
    expect(connectorGeometry(left, right, "ortho").path).toContain("L")
  })

  test("manages nested breadcrumb trails and ancestor fallback cleanly", () => {
    expect(pushTrail(["/boards/local/a"], "/boards/local/b", "/boards/local/c")).toEqual(["/boards/local/a", "/boards/local/b"])
    const graph = new Map<string, readonly string[]>([
      ["/boards/local/root", ["/boards/local/child"]],
      ["/boards/local/child", ["/boards/local/leaf"]],
    ])

    expect(resolveAncestorTrail("/boards/local/leaf", graph)).toEqual(["/boards/local/root", "/boards/local/child"])
  })
})

describe("board stories", () => {
  test("creates a board, composes declarative widgets with place_near/set_view/set_state, and introspects /views", async () => {
    const s = story(imagine)

    await s.world.send({ kind: "files", boards: [], customViews: [], compiled: {} })

    const root = s.agent.sees("/") as { boards: unknown[] }

    expect(root.boards).toEqual([])

    const catalog = s.agent.sees("/views") as { stdlib: { type: string }[]; custom: unknown[] }

    expect(catalog.stdlib.some((v) => v.type === "Stack")).toBe(true)
    expect(catalog.stdlib.some((v) => v.type === "BarList")).toBe(true)

    const created = await s.agent.call("/", "create_board", {
      source: "local",
      name: "demo-wall",
      title: "Demo Wall",
      state: JSON.stringify({ selected: "a" }),
    })

    expect(created.outcome).toBe("written")

    const viewTree: ViewNode = {
      type: "Stack",
      props: { gap: 10 },
      children: [
        { type: "Metric", props: { label: "Status", value: { $board: "selected" } } },
        { type: "Button", props: { label: "Select B", set: "board.selected", value: "b" } },
      ],
    }

    const placedA = await s.agent.call("/boards/local/demo-wall", "place", {
      id: "summary",
      chrome: "sheet",
      title: "Summary",
      view: JSON.stringify(viewTree),
      markdown: "",
      state: "",
      tag: "",
      salience: "foreground",
      link: "",
      x: 40,
      y: 40,
      w: 0,
      h: 0,
      tone: "accent",
      snap: true,
    })

    expect(placedA.outcome).toBe("written")

    const placedB = await s.agent.call("/boards/local/demo-wall", "place_near", {
      id: "note-1",
      chrome: "note",
      title: "Note",
      view: "",
      markdown: "Key **observation**",
      state: "",
      tag: "",
      salience: "normal",
      link: "",
      tone: "neutral",
      anchor: "summary",
      relation: "right",
      align: "start",
      gap: 40,
      w: 0,
      h: 0,
    })

    expect(placedB.outcome).toBe("written")

    const updated = await s.agent.call("/boards/local/demo-wall", "set_view", {
      id: "note-1",
      view: "",
      markdown: "Revised **observation**",
      state: "",
      title: "Updated Note",
      tag: "",
      chrome: "",
      salience: "",
      tone: "",
      link: "",
    })

    expect(updated.outcome).toBe("written")

    const patched = await s.agent.call("/boards/local/demo-wall", "set_state", {
      id: "",
      patch: JSON.stringify({ selected: "b" }),
      replace: false,
    })

    expect(patched.outcome).toBe("written")

    const framed = await s.agent.call("/boards/local/demo-wall", "fit_frame", {
      id: "grp",
      title: "Cluster",
      members: "summary,note-1",
      padding: 40,
      tag: "",
      tone: "neutral",
      link: "",
    })

    expect(framed.outcome).toBe("written")

    const boardView = s.agent.sees("/boards/local/demo-wall") as {
      state: Record<string, unknown>
      widgets: SpatialWidget[]
      layout: { overlapCount: number; straddling: unknown[] }
    }

    expect(boardView.state).toEqual({ selected: "b" })
    expect(boardView.widgets).toHaveLength(3)
    expect(boardView.layout.overlapCount).toBe(0)
    expect(boardView.layout.straddling).toEqual([])
  })
})

describe("the picker and board links", () => {
  test("/ lists every board, tracked, local and in a subfolder (which opens), with file, widgets and links both ways; no direction", async () => {
    const s = story(imagine)
    const board = (title: string, links: string[] = []) => ({
      version: 2 as const,
      title,
      grid: 20,
      widgets: links.map((link, i) => widget({ id: `door-${i}`, x: i * 300, y: 0, w: 260, h: 140, link })),
      edges: [],
    })

    await s.world.send({
      kind: "files",
      boards: [
        { source: "tracked", name: "system", board: board("System", ["/boards/tracked/deep/part", "/boards/local/draft"]) },
        { source: "tracked", name: "deep/part", board: board("Part") },
        { source: "local", name: "draft", board: board("Draft", ["/imagine/boards/tracked/deep/part"]) },
      ],
      customViews: [],
      compiled: {},
    })

    expect(s.agent.sees("/")).toMatchObject({
      boards: [
        {
          at: "/boards/tracked/system",
          source: "tracked",
          file: "canvases/system.canvas.json",
          widgets: 2,
          links: ["/boards/tracked/deep/part", "/boards/local/draft"],
          linkedFrom: [],
        },
        {
          at: "/boards/tracked/deep/part",
          source: "tracked",
          file: "canvases/deep/part.canvas.json",
          widgets: 0,
          links: [],
          linkedFrom: ["/boards/tracked/system", "/boards/local/draft"],
        },
        {
          at: "/boards/local/draft",
          source: "local",
          file: ".local/canvases/draft.canvas.json",
          widgets: 1,
          links: ["/boards/tracked/deep/part"],
          linkedFrom: ["/boards/tracked/system"],
        },
      ],
    })
    expect(s.agent.sees("/boards/tracked/deep/part")).toMatchObject({ title: "Part", file: "canvases/deep/part.canvas.json" })
    expect(await s.agent.call("/boards/tracked/deep/part", "set_grid", { grid: 40 })).toMatchObject({ outcome: "written" })
    expect(s.agent.offered("/")).toEqual(["create_board"])
    expect(await s.agent.call("/", "turn", { said: "go", so: "so: go" })).toMatchObject({ outcome: "refused" })
  })

  test("a link with the retired /canvas/ prefix still reaches its board", async () => {
    const s = story(imagine)

    await s.world.send({ kind: "files", boards: [], customViews: [], compiled: {} })
    expect(await s.agent.call("/", "create_board", { source: "local", name: "target", title: "Target", state: "" })).toMatchObject({ outcome: "written" })
    expect(await s.agent.call("/", "create_board", { source: "local", name: "from", title: "From", state: "" })).toMatchObject({ outcome: "written" })

    const placed = await s.agent.call("/boards/local/from", "place_near", {
      id: "door",
      chrome: "sheet",
      title: "Door",
      view: "",
      markdown: "to the target",
      state: "",
      tag: "",
      salience: "normal",
      link: "/canvas/boards/local/target",
      tone: "neutral",
      anchor: "",
      relation: "right",
      align: "start",
      gap: 40,
      w: 0,
      h: 0,
    })

    expect(placed).toMatchObject({ outcome: "written" })
    expect(s.agent.sees("/")).toMatchObject({
      boards: [{ name: "from", links: ["/boards/local/target"] }, { name: "target", linkedFrom: ["/boards/local/from"] }],
    })
  })
})

describe("v2 board persistence, custom TSX views & UI rendering", () => {
  test("persists v2 boards and rejects symlinks and oversized files", () => {
    const dir = mkdtempSync(join(tmpdir(), "canvas-v2-files-"))

    try {
      expect(scanBoards(dir)).toEqual([])
      writeBoard(dir, "tracked", "demo", {
        version: 2,
        title: "Demo",
        grid: 20,
        state: { filter: "all" },
        widgets: [
          widget({
            id: "w1",
            x: 40,
            y: 40,
            w: 300,
            h: 160,
            view: { type: "Heading", props: { title: "Hello" } },
          }),
        ],
        edges: [],
      })

      mkdirSync(join(dir, ".local/canvases"), { recursive: true })
      writeFileSync(join(dir, "canvases/large.canvas.json"), Buffer.alloc(1024 * 1024 + 1))
      symlinkSync(join(dir, "canvases/demo.canvas.json"), join(dir, ".local/canvases/link.canvas.json"))

      const found = scanBoards(dir)

      expect(found).toHaveLength(1)
      expect(found[0]?.board.version).toBe(2)
      expect(found[0]?.board.state).toEqual({ filter: "all" })
      expect(found[0]?.board.widgets[0]?.view?.type).toBe("Heading")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("discovers and compiles custom TSX views with bridged React & Kit imports", async () => {
    const dir = mkdtempSync(join(tmpdir(), "canvas-v2-views-"))

    try {
      mkdirSync(join(dir, ".local/canvases/views"), { recursive: true })
      writeFileSync(
        join(dir, ".local/canvases/views/PulseCard.tsx"),
        `import { useState } from "react"\nimport { cn } from "babavoss/ui"\nexport default function PulseCard({ label }: { label: string }) {\n  const [n] = useState(1)\n  return <div className={cn("p-2")}>{label}: {n}</div>\n}\n`,
      )

      const views = scanCustomViews(dir)

      expect(views).toHaveLength(1)
      expect(views[0]?.typeName).toBe("custom/PulseCard")

      const compiled = await compileCustomView(views[0]!)

      expect(compiled.error).toBeUndefined()
      expect(compiled.code).toContain("__BABA_CANVAS_DEPS__")
      expect(compiled.code).toContain("PulseCard")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("renders declarative ViewTree with state-to-props bindings and sticky-note Markdown without looping", () => {
    const tree: ViewNode = {
      type: "Stack",
      props: { gap: 8 },
      children: [
        { type: "Heading", props: { title: { $board: "title" } } },
        { type: "Metric", props: { label: "Sockets", value: { $: "sockets" }, tone: "success" } },
        { type: "Badge", props: { label: "Hidden" }, when: { state: "sockets", eq: "6 / 6" } },
        { type: "Badge", props: { label: "Visible" }, when: { state: "sockets", eq: "1 / 6" } },
      ],
    }
    const rendered = renderToStaticMarkup(
      createElement(
        BoardStateProvider,
        { initialState: { title: "Live Pool" }, viewVersions: {} },
        createElement(
          WidgetStateProvider,
          { initialState: { sockets: "1 / 6" } },
          createElement(ViewTree, {
            node: tree,
            host: {
              widgetId: "pool",
              chrome: "sheet",
              focused: false,
              dragging: false,
              openLink: () => {},
              mode: "dark",
              scale: 1,
              reduced: false,
              theme: "neutral",
              numbers: { hue: 0, tint: 0, vivid: 0 },
            },
          }),
        ),
      ),
    )

    expect(rendered).toContain("Live Pool")
    expect(rendered).toContain("1 / 6")
    expect(rendered).toContain("Visible")
    expect(rendered).not.toContain("Hidden")
  })
})
