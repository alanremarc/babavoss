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
    // Not enlisted: it has no desk, is told so, and reads the whole.
    expect(joined.stdout).toContain("builder has no desk in this session")
    expect(joined.stdout).toContain("brief-board")

    // Enlisted: a join answers with the member's desk, and which tabs are open.
    expect(root(["/members", "enlist", "name=reader", "framing=the one who reads", "task=Read the brief.", "model=m"]).status).toBe(0)

    const seated = member(["join", name, "reader"])

    expect(seated.status, seated.stderr).toBe(0)
    expect(seated.stdout).toContain('task: "Read the brief."')
    // A member that joins is told which tabs are open, and not their content: that it reads when it works there.
    expect(seated.stdout).toContain("open tabs: /brief-board (skill: .agents/skills/brief-board/SKILL.md)")
    expect(seated.stdout).not.toContain("initial")
    expect(seated.stderr).toBe("")
    expect(member(["join", name, "builder"]).status).toBe(0)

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

test("root and two members share one conversation: each names itself with --as, one that names nobody is refused and writes nothing", () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-shared-repo-")))
  const home = realpathSync(mkdtempSync(join(tmpdir(), "baba-shared-home-")))
  const env = { ...process.env, HOME: home, BABAVOSS_HOME: join(home, ".baba"), BABAVOSS_PORT: "0", CLAUDE_CODE_SESSION_ID: "shared-conversation", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" }
  const baba = (args: string[]) => spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd: repo, encoding: "utf8", env })

  try {
    expect(baba(["new", "brief-board", "--from", `file:${checkout}`]).status).toBe(0)
    writeFileSync(join(repo, ".agents/skills/brief-board/surface/src/surface.ts"), SURFACE)

    const opened = baba(["open", "brief-board"])

    expect(opened.status, opened.stderr).toBe(0)

    const name = /^agent: (.+)$/m.exec(opened.stdout)![1]!.toLowerCase().replace(/ /g, "-")

    // Root passes --as root from its first command, before any member has joined; nothing is shared yet to end.
    expect(baba(["/brief-board/detail", "--as", "root"]).status).toBe(0)
    expect(baba(["join", name, "root"]).stdout).toContain("nothing in this conversation is shared, and nothing changed")

    // join takes --as where it is the member's own name, and refuses another, saying why.
    const alpha = baba(["join", name, "alpha", "--as", "alpha"])

    expect(alpha.status, alpha.stderr).toBe(0)
    expect(alpha.stdout).toContain("pass --as alpha on every baba command")
    expect(baba(["join", name, "beta", "--as", "alpha"]).stderr).toContain("--as alpha is not beta")
    expect(baba(["join", name, "beta"]).status).toBe(0)

    // --as=NAME, and --as after a program, name who runs it; --as twice is refused for that.
    expect(baba(["--as=beta", "/brief-board/detail"]).status).toBe(0)
    expect(baba(["-e", "print(1)", "--as", "alpha"]).status).toBe(0)
    expect(baba(["/brief-board/detail", "--as", "alpha", "--as", "beta"]).stderr).toContain("--as is given twice")

    // Each holds the detail as seen, under its own name.
    for (const who of ["root", "alpha", "beta"]) expect(baba(["/brief-board/detail", "--as", who]).stdout).toContain('text: "initial"')

    const edited = baba(["--as", "alpha", "/brief-board/detail", "edit", "text=from alpha"])

    expect(edited.status, edited.stderr).toBe(0)
    expect(baba(["/brief-board/detail", "--as", "beta"]).stdout).toContain("changed by alpha:")
    expect(baba(["/brief-board/detail", "--as", "root"]).stdout).toContain("changed by alpha:")

    // A command that names nobody is refused, and writes nothing.
    const unnamed = baba(["/brief-board/detail", "edit", "text=from nobody"])

    expect(unnamed.status).not.toBe(0)
    expect(unnamed.stderr).toContain("this conversation is shared")
    expect(baba(["/brief-board/detail", "--as", "beta"]).stdout).not.toContain("from nobody")

    // baba start passes --as on to the runtime it starts, whose own board read then names who runs it.
    const started = baba(["start", "--as", "root"])

    expect(started.status, started.stderr).toBe(0)
    expect(started.stderr).not.toContain("this conversation is shared")

    // --as root is root: a member is told root changed it.
    expect(baba(["/brief-board/detail", "edit", "text=from root", "--as", "root"]).status).toBe(0)
    expect(baba(["/brief-board/detail", "--as", "beta"]).stdout).toContain("changed by root:")

    // Root ends sharing by joining its own session as root; a late member is then told to stop, never that it is root.
    expect(baba(["join", name, "root", "--as", "root"]).stdout).toContain("this conversation is no longer shared")
    expect(baba(["/brief-board/detail"]).status).toBe(0)
    expect(baba(["/brief-board/detail", "--as", "root"]).status).toBe(0)

    const late = baba(["/brief-board/detail", "--as", "alpha"])

    expect(late.status).not.toBe(0)
    expect(late.stderr).toContain("root has ended sharing and your work here is over: stop and report")
    expect(late.stderr).not.toContain("you are this session's root")
  } finally {
    baba(["sleep"])
    rmSync(repo, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
}, 90_000)
