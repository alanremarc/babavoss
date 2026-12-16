// Edit Mode's health checks on fixture babas: each passes on a sound baba, and fails, with its reason and file:line,
// on a page that does not build, a type error, a deep import, and a promptware warning the microscope reports.
import { afterAll, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { runHealth, type HealthCheck } from "../../../host/shell/src/health.ts"

const checkout = join(import.meta.dir, "../../..")
const dirs: string[] = []

/** A baba in a temp dir, its dependencies this checkout's: sound, but for the files given. */
const fixture = (files: Record<string, string> = {}) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "baba-health-")))
  const sound: Record<string, string> = {
    "package.json": JSON.stringify({ name: "fixture", private: true, type: "module" }),
    "src/baba.ts": `import { action, view } from "babavoss/core"\n\nexport const tick = action({ name: "tick", description: "Tick", subject: {}, inputs: {}, update: (m: number) => ({ model: m + 1 }) })\nexport const views = view([tick], { "/": (m: number) => ({ count: m }) })\n`,
    "ui/index.tsx": `import { Frame } from "babavoss/ui"\n\nexport default function Page() {\n  return <div data-frame={typeof Frame}>ok</div>\n}\n`,
    "spec/baba.spec.ts": `import { expect, it } from "bun:test"\n\nit("counts", () => expect(1).toBe(1))\n`,
  }

  dirs.push(dir)
  symlinkSync(join(checkout, "node_modules"), join(dir, "node_modules"))
  for (const [file, text] of Object.entries({ ...sound, ...files })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }

  return dir
}

const quiet = async () => ({ diagnostics: [{ severity: "note", summary: "a note" }] })
const byName = (health: HealthCheck[]) => Object.fromEntries(health.map((c) => [c.name, c]))

afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("a baba's health", () => {
  it("passes every check on a sound baba, each with its time", async () => {
    const health = await runHealth(fixture(), quiet)

    expect(health.map((c) => [c.name, c.status, c.reason])).toEqual([
      ["page", "passed", undefined],
      ["types", "passed", undefined],
      ["border", "passed", undefined],
      ["promptware", "passed", undefined],
    ])
    for (const check of health) expect(check.durationMs).toBeGreaterThanOrEqual(0)
  })

  it("fails each check with the first reason, file:line first where there is one", async () => {
    const dir = fixture({
      "ui/index.tsx": `import { Missing } from "./nowhere.tsx"\n\nexport default function Page() {\n  return <Missing />\n}\n`,
      "src/broken.ts": `export const n: number = "not a number"\n`,
      "src/deep.ts": `import type { View } from "babavoss/core/baba/view.ts"\nimport { helper } from "../../outside.ts"\n\nexport type V = View\nexport const h = helper\n`,
    })
    const read = async () => ({
      diagnostics: [
        { severity: "note", summary: "a note" },
        { severity: "warn", summary: "Root bloat", file: "SKILL.md", line: 3 },
        { severity: "warn", summary: "Blind prior" },
      ],
    })
    const health = byName(await runHealth(dir, read))

    expect(health.page!.status).toBe("failed")
    expect(health.page!.reason).toContain("ui/index.tsx:1")
    expect(health.page!.reason).toContain("nowhere.tsx")
    expect(health.types!.status).toBe("failed")
    expect(health.types!.reason).toStartWith("src/broken.ts:1: TS2322:")
    expect(health.border!.status).toBe("failed")
    expect(health.border!.reason).toBe("src/deep.ts:1: imports babavoss/core/baba/view.ts, which babavoss does not export (and 1 more)")
    expect(health.promptware!).toMatchObject({ status: "failed", reason: "2 warnings; SKILL.md:3: Root bloat" })
  })

  it("skips what it cannot check, and says why", async () => {
    const health = byName(await runHealth(fixture(), async () => undefined))

    expect(health.promptware).toMatchObject({ status: "skipped", reason: "the microscope does not know this skill" })
  })
})
