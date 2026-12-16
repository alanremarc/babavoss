// Specs for clean-slate skill scaffolding (`createCleanBaba`) and ad-hoc `open_path` mounting in the shell.
import { afterEach, describe, expect, it } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { run, baba, view, type AnyBaba, type Ports, type Saved } from "../../../core/index.ts"
import { createCleanBaba, validateBabaName } from "../../../host/shell/src/scaffold.ts"
import { shell } from "../../../host/shell/src/shell.ts"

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

const stubBaba = (title: string, description: string): AnyBaba => {
  const pages = view([], { "/": () => ({ title }) })

  return baba<Record<string, never>, { kind: "none" }, never>({
    description,
    init: () => ({}),
    update: (m) => ({ model: m }),
    view: pages.view,
    run: async () => {},
    failed: () => ({ kind: "none" }),
  }) as AnyBaba
}

describe("skill's baba scaffolding & open_path", () => {
  it("validates kebab-case names and scaffolds a minimal skill + baba package", () => {
    expect(validateBabaName("baba")).toBeDefined()
    expect(validateBabaName("tribe")).toBeDefined()
    // The root skill's name and its places' are no baba's.
    for (const name of ["babavoss", "skills", "settings"]) expect(validateBabaName(name)).toBeDefined()
    expect(validateBabaName("Bad Name")).toBeDefined()
    expect(validateBabaName("month-close")).toBeUndefined()

    const project = makeDir("baba-scaffold-")
    const created = createCleanBaba(project, "month-close")

    expect(created.name).toBe("month-close")
    expect(existsSync(join(created.skillDir, "SKILL.md"))).toBe(true)
    expect(readFileSync(join(created.skillDir, "SKILL.md"), "utf8")).toContain("baba open month-close")
    expect(existsSync(join(created.dir, "tsconfig.json"))).toBe(true)
    expect(existsSync(join(created.dir, "src/baba.ts"))).toBe(true)
    expect(existsSync(join(created.dir, "src/serve.ts"))).toBe(true)
    expect(existsSync(join(created.dir, "ui/index.tsx"))).toBe(true)
    expect(existsSync(join(created.dir, "spec/baba.spec.ts"))).toBe(true)
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).toContain('"babavoss/ui"')
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).toContain('"babavoss/ui"')
    expect(readFileSync(join(created.dir, "ui/index.tsx"), "utf8")).not.toContain("lucide-react")

    const pkg = JSON.parse(readFileSync(join(created.dir, "package.json"), "utf8")) as { name: string; baba: { icon: string } }

    expect(pkg.name).toBe("month-close")
    expect(pkg.baba.icon).toBe("box")
  })

  it("mounts ad-hoc baba directories via open_path and gives each baba one tab", async () => {
    const adhoc = join(makeDir("baba-adhoc-"), "triage-tool")

    mkdirSync(join(adhoc, "baba/src"), { recursive: true })
    writeFileSync(join(adhoc, "SKILL.md"), "---\nname: triage-tool\ndescription: Triage bugs.\n---\n")
    writeFileSync(join(adhoc, "baba/src/serve.ts"), "// adhoc")

    const r = run(
      shell(
        { ext: stubBaba("Ext", "External tool") },
        {
          title: "Studio",
          lifecycle: {
            mount(targetPath) {
              if (!existsSync(targetPath)) throw new Error(`not found: ${targetPath}`)

              return { name: "triage-tool", baba: stubBaba("Triage Tool", "Triage bugs.") }
            },
          },
        }
      ),
      memory()
    )

    try {
      // Opening a baba twice focuses the existing tab rather than creating a duplicate.
      expect(await r.call("/", "open", { name: "ext" }, "agent")).toMatchObject({
        outcome: "written",
        view: { tabs: [{ at: "/ext", surface: "ext" }] },
      })
      expect(await r.call("/", "open", { name: "ext" }, "agent")).toMatchObject({
        outcome: "written",
        view: { tabs: [{ at: "/ext", surface: "ext" }], pointed: { at: "/ext" } },
      })

      // Ad-hoc open_path mounts and opens a baba tab synchronously in one call.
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
