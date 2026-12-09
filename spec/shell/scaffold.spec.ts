// Specs for clean-slate surface scaffolding, shell-level create_surface / delete_surface lifecycle actions, and
// Edit Mode's React 19 Fiber tree inspection helpers.
import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { run, surface, view, type AnySurface, type Ports, type Saved } from "../../framework/core/index.ts"
import { createCleanSurface, deleteProjectSurface } from "../../framework/shell/src/scaffold.ts"
import { shell } from "../../framework/shell/src/surface.ts"
import { classifyComponent, collectXrayNodes, deriveLayoutFormula, pickNodeAtPoint, summarizeTree, type InspectedNode } from "../../framework/shell/ui/fiber.ts"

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

const settled = (r: { busy: () => number; subscribe: (fn: () => void) => () => void }) =>
  new Promise<void>((done) => {
    if (!r.busy()) return done()
    const off = r.subscribe(() => {
      if (!r.busy()) {
        off()
        done()
      }
    })
  })

const stubSurface = (title: string, description: string): AnySurface => {
  const pages = view([], { "/": () => ({ title }) })

  return surface<Record<string, never>, { kind: "none" }, never>({
    description,
    init: () => ({}),
    update: (m) => ({ model: m }),
    view: pages.view,
    run: async () => {},
    failed: () => ({ kind: "none" }),
  }) as AnySurface
}

describe("shell surface lifecycle (create_surface / delete_surface / open_path)", () => {
  it("scaffolds a clean-slate skill surface in .agents/skills/NAME, mounts ad-hoc paths, and safely deletes local vs external surfaces", async () => {
    const project = makeDir("baba-scaffold-")
    const external = makeDir("baba-ext-surface-")
    const adhoc = join(makeDir("baba-adhoc-"), "triage-tool")

    mkdirSync(join(external, "src"), { recursive: true })
    writeFileSync(join(external, "src/serve.ts"), "// external")
    mkdirSync(join(adhoc, "surface/src"), { recursive: true })
    writeFileSync(join(adhoc, "SKILL.md"), "---\nname: triage-tool\ndescription: Triage bugs.\n---\n")
    writeFileSync(join(adhoc, "surface/src/serve.ts"), "// adhoc")

    const r = run(
      shell(
        { ext: stubSurface("Ext", "External tool") },
        project,
        {},
        undefined,
        "Studio",
        undefined,
        {
          create(name, description) {
            const { description: desc } = createCleanSurface(project, name, description)

            return stubSurface(name, desc)
          },
          delete(name) {
            return deleteProjectSurface(project, name)
          },
          mount(targetPath) {
            if (!existsSync(targetPath)) throw new Error(`not found: ${targetPath}`)

            return { name: "triage-tool", surface: stubSurface("Triage Tool", "Triage bugs.") }
          },
        }
      ),
      memory()
    )

    try {
      // Refuses reserved, invalid, and duplicate names.
      expect(await r.call("/", "create_surface", { name: "tabs", description: "" }, "agent")).toMatchObject({ outcome: "refused" })
      expect(await r.call("/", "create_surface", { name: "Bad Name", description: "" }, "agent")).toMatchObject({ outcome: "refused" })
      expect(await r.call("/", "create_surface", { name: "ext", description: "" }, "agent")).toMatchObject({ outcome: "refused" })

      // Creates a clean-slate skill directory with SKILL.md + surface/ package (and zero baba.json).
      const created = await r.call("/", "create_surface", { name: "review-queue", description: "Triage incoming changes." }, "agent")

      expect(created.outcome).toBe("written")
      await settled(r)

      const skillDir = join(project, ".agents/skills/review-queue")
      const dir = join(skillDir, "surface")

      expect(existsSync(join(skillDir, "SKILL.md"))).toBe(true)
      expect(readFileSync(join(skillDir, "SKILL.md"), "utf8")).toContain("baba open review-queue")
      expect(existsSync(join(dir, "src/surface.ts"))).toBe(true)
      expect(existsSync(join(dir, "src/serve.ts"))).toBe(true)
      expect(existsSync(join(dir, "ui/index.tsx"))).toBe(true)
      expect(readFileSync(join(dir, "ui/index.tsx"), "utf8")).toContain("Clean slate")
      expect(existsSync(join(project, "baba.json"))).toBe(false)

      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { name: string; baba: { description: string } }

      expect(pkg.name).toBe("review-queue")
      expect(pkg.baba.description).toBe("Triage incoming changes.")

      // Newly created skill surface is immediately openable in the running shell.
      expect(await r.call("/", "open", { surface: "review-queue" }, "agent")).toMatchObject({
        outcome: "written",
        view: { tabs: [{ at: "/review-queue", surface: "review-queue" }] },
      })

      // Ad-hoc open_path mounts and opens a surface tab synchronously in one call.
      expect(await r.call("/", "open_path", { path: adhoc }, "agent")).toMatchObject({
        outcome: "written",
        view: {
          tabs: [
            { at: "/review-queue", surface: "review-queue" },
            { at: "/triage-tool", surface: "triage-tool" },
          ],
        },
      })

      // Deleting the local skill surface closes its open tab and removes `.agents/skills/review-queue`.
      expect(await r.call("/", "delete_surface", { name: "review-queue" }, "agent")).toMatchObject({ outcome: "written" })
      await settled(r)
      expect(existsSync(skillDir)).toBe(false)
      expect(r.read("/")?.tabs).toEqual([expect.objectContaining({ at: "/triage-tool", surface: "triage-tool" })])

      // Deleting an external surface unregisters it from the session WITHOUT touching the external directory.
      expect(await r.call("/", "delete_surface", { name: "ext" }, "agent")).toMatchObject({ outcome: "written" })
      await settled(r)
      expect(existsSync(external)).toBe(true)
    } finally {
      await r.stop()
    }
  })
})

describe("edit mode fiber tree helpers", () => {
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
