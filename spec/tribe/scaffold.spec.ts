// Specs for clean-slate skill scaffolding (`createCleanSurface`) and ad-hoc `open_path` mounting in the shell.
import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { run, surface, view, type AnySurface, type Ports, type Saved } from "../../framework/core/index.ts"
import { createCleanSurface, validateSurfaceName } from "../../framework/tribe/src/scaffold.ts"
import { shell } from "../../framework/tribe/src/surface.ts"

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

describe("skill surface scaffolding & open_path", () => {
  it("validates kebab-case names and scaffolds a minimal skill + surface package", () => {
    expect(validateSurfaceName("baba")).toBeDefined()
    expect(validateSurfaceName("tribe")).toBeDefined()
    expect(validateSurfaceName("settings")).toBeDefined()
    expect(validateSurfaceName("Bad Name")).toBeDefined()
    expect(validateSurfaceName("month-close")).toBeUndefined()

    const project = makeDir("baba-scaffold-")
    const created = createCleanSurface(project, "month-close")

    expect(created.name).toBe("month-close")
    expect(existsSync(join(created.skillDir, "SKILL.md"))).toBe(true)
    expect(readFileSync(join(created.skillDir, "SKILL.md"), "utf8")).toContain("baba open month-close")
    expect(existsSync(join(created.dir, "tsconfig.json"))).toBe(true)
    expect(existsSync(join(created.dir, "src/surface.ts"))).toBe(true)
    expect(existsSync(join(created.dir, "src/serve.ts"))).toBe(true)
    expect(existsSync(join(created.dir, "ui/index.tsx"))).toBe(true)
    expect(existsSync(join(created.dir, "spec/surface.spec.ts"))).toBe(true)
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).toContain('"babavoss/kit"')
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).toContain('"babavoss/ui"')
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).not.toContain("lucide-react")

    const pkg = JSON.parse(readFileSync(join(created.dir, "package.json"), "utf8")) as { name: string; baba: { icon: string } }

    expect(pkg.name).toBe("month-close")
    expect(pkg.baba.icon).toBe("box")
  })

  it("mounts ad-hoc surface directories via open_path and gives each surface one tab", async () => {
    const adhoc = join(makeDir("baba-adhoc-"), "triage-tool")

    mkdirSync(join(adhoc, "surface/src"), { recursive: true })
    writeFileSync(join(adhoc, "SKILL.md"), "---\nname: triage-tool\ndescription: Triage bugs.\n---\n")
    writeFileSync(join(adhoc, "surface/src/serve.ts"), "// adhoc")

    const r = run(
      shell(
        { ext: stubSurface("Ext", "External tool") },
        {
          title: "Studio",
          lifecycle: {
            mount(targetPath) {
              if (!existsSync(targetPath)) throw new Error(`not found: ${targetPath}`)

              return { name: "triage-tool", surface: stubSurface("Triage Tool", "Triage bugs.") }
            },
          },
        }
      ),
      memory()
    )

    try {
      // Opening a surface twice focuses the existing tab rather than creating a duplicate.
      expect(await r.call("/", "open", { surface: "ext" }, "agent")).toMatchObject({
        outcome: "written",
        view: { tabs: [{ at: "/ext", surface: "ext" }] },
      })
      expect(await r.call("/", "open", { surface: "ext" }, "agent")).toMatchObject({
        outcome: "written",
        view: { tabs: [{ at: "/ext", surface: "ext" }], pointed: { at: "/ext" } },
      })

      // Ad-hoc open_path mounts and opens a surface tab synchronously in one call.
      expect(await r.call("/", "open_path", { path: adhoc }, "agent")).toMatchObject({
        outcome: "written",
        view: {
          tabs: [
            { at: "/ext", surface: "ext" },
            { at: "/triage-tool", surface: "triage-tool" },
          ],
        },
      })
    } finally {
      await r.stop()
    }
  })
})
