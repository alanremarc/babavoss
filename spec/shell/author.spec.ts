// Specs for the built-in Author surface: project surface discovery (excluding itself), creating & deleting local
// surfaces (and safely unregistering external surfaces), bird's-eye preview controls, and React Fiber tree helpers.
import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { run, story, type Ports, type Saved } from "../../framework/core/index.ts"
import { author, createProjectSurface, deleteProjectSurface, discoverProjectSurfaces } from "../../framework/shell/author/src/surface.ts"
import { classifyComponent, collectXrayNodes, deriveLayoutFormula, pickNodeAtPoint, summarizeTree, type InspectedNode } from "../../framework/shell/author/ui/fiber.ts"

const dirs: string[] = []
const makeDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const memory = <M>(): Pick<Ports<M>, "load" | "save"> => {
  let kept: Saved | undefined

  return { load: () => kept, save: (saved) => void (kept = saved) }
}

const settled = (r: { read: (path: string) => Record<string, unknown> | undefined; subscribe: (fn: () => void) => () => void }) =>
  new Promise<void>((done) => {
    if (r.read("/")?.busy === undefined) return done()
    const off = r.subscribe(() => {
      if (r.read("/")?.busy === undefined) {
        off()
        done()
      }
    })
  })

describe("author surface", () => {
  it("discovers every project surface except author itself", () => {
    const project = makeDir("baba-author-discover-")
    const notesDir = join(project, ".baba/surfaces/notes")

    mkdirSync(join(notesDir, "src"), { recursive: true })
    writeFileSync(join(notesDir, "src/surface.ts"), "export default {}")
    writeFileSync(join(notesDir, "package.json"), JSON.stringify({ name: "notes", baba: { description: "Project notes" } }))
    writeFileSync(
      join(project, "baba.json"),
      JSON.stringify({
        surfaces: {
          notes: "./.baba/surfaces/notes",
          author: "./.baba/surfaces/author",
        },
      })
    )

    expect(discoverProjectSurfaces(project)).toEqual([
      { id: "notes", source: "./.baba/surfaces/notes", description: "Project notes", url: "/_s/notes/", local: true },
    ])
  })

  it("creates and deletes local surfaces on disk and in baba.json, while only unregistering external surfaces", async () => {
    const project = makeDir("baba-author-crud-")
    const external = makeDir("baba-author-ext-")

    mkdirSync(join(external, "src"), { recursive: true })
    writeFileSync(join(external, "src/serve.ts"), "// external")
    writeFileSync(join(external, "package.json"), JSON.stringify({ name: "ext-tool", description: "External tool" }))
    writeFileSync(join(project, "baba.json"), JSON.stringify({ title: "Demo", surfaces: { ext: external } }))

    const r = run(author(project), memory())

    try {
      expect(r.read("/")).toMatchObject({
        title: "Author",
        target: "ext",
        targets: [{ id: "ext", local: false }],
      })

      // Refuses reserved and invalid names.
      expect(await r.call("/", "create", { name: "author", description: "" }, "agent")).toMatchObject({ outcome: "refused" })
      expect(await r.call("/", "create", { name: "Bad Name", description: "" }, "agent")).toMatchObject({ outcome: "refused" })
      expect(await r.call("/", "create", { name: "ext", description: "" }, "agent")).toMatchObject({ outcome: "refused" })

      // Creates a brand-new local surface package, updates package.json & baba.json, and selects it.
      const created = await r.call("/", "create", { name: "review-queue", description: "Review pending items. Use when triaging." }, "agent")

      expect(created.outcome).toBe("written")
      await settled(r)

      const dir = join(project, ".baba/surfaces/review-queue")

      expect(existsSync(join(dir, "src/surface.ts"))).toBe(true)
      expect(existsSync(join(dir, "src/serve.ts"))).toBe(true)
      expect(existsSync(join(dir, "ui/index.tsx"))).toBe(true)

      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string; baba: { description: string } }

      expect(pkg.name).toBe("review-queue")
      expect(pkg.baba.description).toBe("Review pending items. Use when triaging.")

      const manifest = JSON.parse(readFileSync(join(project, "baba.json"), "utf8")) as { title: string; surfaces: Record<string, string> }

      expect(manifest.title).toBe("Demo")
      expect(manifest.surfaces["review-queue"]).toBe("./.baba/surfaces/review-queue")
      expect(r.read("/")).toMatchObject({ target: "review-queue" })

      // Refuses deleting author itself or unknown surfaces.
      expect(await r.call("/", "delete", { name: "author" }, "agent")).toMatchObject({ outcome: "refused" })
      expect(await r.call("/", "delete", { name: "missing" }, "agent")).toMatchObject({ outcome: "refused" })

      // Deletes the local surface from baba.json AND removes its local directory.
      const deletedLocal = await r.call("/", "delete", { name: "review-queue" }, "agent")

      expect(deletedLocal.outcome).toBe("written")
      await settled(r)
      expect(existsSync(dir)).toBe(false)
      expect(JSON.parse(readFileSync(join(project, "baba.json"), "utf8")).surfaces["review-queue"]).toBeUndefined()
      expect(r.read("/")).toMatchObject({ target: "ext" })

      // Deleting an external surface unregisters it from baba.json WITHOUT deleting the external folder.
      const deletedExt = await r.call("/", "delete", { name: "ext" }, "agent")

      expect(deletedExt.outcome).toBe("written")
      await settled(r)
      expect(existsSync(external)).toBe(true)
      expect(JSON.parse(readFileSync(join(project, "baba.json"), "utf8")).surfaces).toEqual({})
      expect(r.read("/")?.targets).toEqual([])
    } finally {
      await r.stop()
    }
  })

  it("exposes preview controls and quiet /tree telemetry via story()", async () => {
    const project = makeDir("baba-author-story-")

    createProjectSurface(project, "alpha", "Alpha surface.")
    const { agent } = story(author(project))

    expect(agent.sees("/")).toMatchObject({ target: "alpha", viewport: "wide", xray: false, panelTab: "structure" })
    expect(await agent.call("/", "set_preview", { name: "viewport", value: "narrow" })).toMatchObject({ outcome: "written" })
    expect(await agent.call("/", "set_preview", { name: "xray", value: "true" })).toMatchObject({ outcome: "written" })
    expect(await agent.call("/", "set_preview", { name: "viewport", value: "huge" })).toMatchObject({ outcome: "refused" })

    const summary = { total: 3, frames: 1, slots: 1, kit: 0, custom: 1, customNames: ["AlphaView"] }
    const nodes: InspectedNode[] = [{ id: "0", name: "FrameSplit", kind: "frame", props: { id: "alpha" }, children: [] }]

    expect(
      await agent.call("/", "report_tree", {
        formula: "Frame.Split = Content.Prose",
        summaryJson: JSON.stringify(summary),
        treeJson: JSON.stringify(nodes),
      })
    ).toMatchObject({ outcome: "written" })
    expect(agent.sees("/tree")).toMatchObject({
      target: "alpha",
      viewport: "narrow",
      layoutFormula: "Frame.Split = Content.Prose",
      summary,
      nodes,
    })

    const removed = deleteProjectSurface(project, "alpha")

    expect(removed.removedFiles).toBe(true)
    expect(removed.targets).toEqual([])
  })
})

describe("fiber tree helpers", () => {
  it("classifies frames, slots, kit, and custom components and derives layout formula", () => {
    expect(classifyComponent("FrameSplit")).toBe("frame")
    expect(classifyComponent("SidebarTree")).toBe("slot")
    expect(classifyComponent("Button")).toBe("kit")
    expect(classifyComponent("ShaderCanvas")).toBe("custom")

    const tree: InspectedNode[] = [
      {
        id: "0",
        name: "FrameSplit",
        kind: "frame",
        props: { id: "demo" },
        rect: { x: 0, y: 0, width: 720, height: 500 },
        children: [
          { id: "0.0", name: "SidebarTree", kind: "slot", props: {}, rect: { x: 0, y: 0, width: 200, height: 500 }, children: [] },
          {
            id: "0.1",
            name: "ContentStage",
            kind: "slot",
            props: {},
            rect: { x: 200, y: 0, width: 520, height: 500 },
            children: [{ id: "0.1.0", name: "ShaderCanvas", kind: "custom", props: {}, rect: { x: 220, y: 40, width: 480, height: 420 }, children: [] }],
          },
        ],
      },
    ]

    expect(deriveLayoutFormula(tree)).toBe("Frame.Split = Sidebar.Tree + Content.Stage")
    expect(summarizeTree(tree)).toEqual({ total: 4, frames: 1, slots: 2, kit: 0, custom: 1, customNames: ["ShaderCanvas"] })
    expect(pickNodeAtPoint(tree, 300, 120)?.name).toBe("ShaderCanvas")
    expect(collectXrayNodes(tree).map((n) => n.name)).toEqual(["FrameSplit", "SidebarTree", "ContentStage", "ShaderCanvas"])
  })
})
