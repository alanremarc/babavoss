// Members of one session on a skill surface that runs in its own process: each sees what another changed, named, on a
// path below the tab whose change the tab's own page does not show, and a wait ends on it.
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { spawn, spawnSync } from "node:child_process"
import { expect, test } from "bun:test"

const checkout = resolve(import.meta.dir, "../..")
const SURFACE = `import { action, surface, view, type Update } from "babavoss/core"
export type Model = { text: string }
const edit = action({
  name: "edit",
  description: "edit detail text",
  subject: {},
  inputs: { text: "string" },
  update: (_m: Model, { text }): Update<Model, never> => ({ model: { text } }),
})
const pages = view([edit], {
  "/": () => ({ title: "Brief Board", count: 1 }),
  "/detail": (m) => ({ title: "Detail", text: m.text, edit: edit.bind({}) }),
})
export default surface<Model, { kind: "none" }, never>({
  description: "Brief board with a detail below it.",
  init: () => ({ text: "initial" }),
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
})
`

test("a member's change below a skill surface's tab reaches root's next read by name, and root's change ends the member's wait", async () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-members-repo-")))
  const home = realpathSync(mkdtempSync(join(tmpdir(), "baba-members-home-")))
  const env = (id: string) => ({ ...process.env, HOME: home, BABAVOSS_HOME: join(home, ".baba"), BABAVOSS_PORT: "0", CLAUDE_CODE_SESSION_ID: id, CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" })
  const as = (id: string) => (args: string[]) => spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd: repo, encoding: "utf8", env: env(id) })
  const root = as("members-root")
  const member = as("members-builder")

  try {
    expect(root(["new", "brief-board", "--from", `file:${checkout}`]).status).toBe(0)
    writeFileSync(join(repo, ".agents/skills/brief-board/surface/src/surface.ts"), SURFACE)

    const opened = root(["open", "brief-board"])

    expect(opened.status, opened.stderr).toBe(0)

    const name = /^agent: (.+)$/m.exec(opened.stdout)![1]!.toLowerCase().replace(/ /g, "-")
    const joined = member(["join", name, "builder"])

    expect(joined.status, joined.stderr).toBe(0)

    // Both hold the detail as seen.
    expect(root(["/brief-board/detail"]).stdout).toContain('text: "initial"')
    expect(member(["/brief-board/detail"]).stdout).toContain('text: "initial"')

    const edited = member(["/brief-board/detail", "edit", "text=from the member"])

    expect(edited.status, edited.stderr).toBe(0)
    expect(edited.stdout).not.toContain("changed by")

    const seen = root(["/brief-board/detail"]).stdout

    expect(seen).toContain("changed by builder:")
    expect(seen).toContain('text: "initial" → "from the member"')

    // The member waits; root's change, which the tab's own page does not show, ends the wait at once and is named.
    const waiting = spawn(process.execPath, [join(checkout, "bin/baba.ts"), "wait", "20"], { cwd: repo, env: env("members-builder"), stdio: ["ignore", "pipe", "pipe"] })
    let out = ""

    waiting.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()))

    const ended = new Promise<number>((done) => waiting.on("exit", () => done(Date.now())))

    await new Promise((r) => setTimeout(r, 500))

    const started = Date.now()

    expect(root(["/brief-board/detail", "edit", "text=from root"]).status).toBe(0)
    expect((await ended) - started).toBeLessThan(10_000)
    expect(out).not.toContain("nothing changed")
    expect(member(["/brief-board/detail"]).stdout).toContain("changed by root:")
  } finally {
    root(["sleep"])
    rmSync(repo, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
}, 90_000)
