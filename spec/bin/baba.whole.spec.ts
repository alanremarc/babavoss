// End-to-end tests for the evergreen `baba` CLI: skill scaffolding (`baba new`), zero-config skill discovery,
// isolated process supervision (`baba open <name>` & `baba open <path>`), singleton tabs, and sub-route `--gen` CAS
// across proxied browser edits.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))

test("baba CLI validates arguments and scaffolds a skill with a passing spec", () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-new-")))
  const run = (args: string[], cwd = repo) => {
    const result = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8" })

    return { status: result.status, out: result.stdout, err: result.stderr }
  }

  try {
    expect(run([])).toMatchObject({ status: 2, err: expect.stringContaining("baba new NAME") })
    expect(run(["new", "Month Close"])).toMatchObject({ status: 2, err: expect.stringContaining("kebab-case") })
    expect(run(["new", "baba"])).toMatchObject({ status: 2, err: expect.stringContaining("not baba") })
    expect(run(["new", "tabs"])).toMatchObject({ status: 2, err: expect.stringContaining("tabs") })

    const made = run(["new", "month-close", "--from", `file:${checkout}`])

    expect(made.status, made.err).toBe(0)
    expect(existsSync(join(repo, ".agents/skills/month-close/SKILL.md"))).toBe(true)
    expect(existsSync(join(repo, ".agents/skills/month-close/surface/package.json"))).toBe(true)
    expect(existsSync(join(repo, ".baba"))).toBe(false)
    expect(run(["new", "month-close"])).toMatchObject({ status: 1, err: expect.stringContaining("already exists") })

    const installed = spawnSync(process.execPath, ["install"], { cwd: join(repo, ".agents/skills/month-close/surface"), encoding: "utf8" })

    expect(installed.status, installed.stderr).toBe(0)

    const spec = spawnSync(process.execPath, ["test"], { cwd: join(repo, ".agents/skills/month-close/surface"), encoding: "utf8" })

    expect(spec.status, spec.stderr).toBe(0)
    expect(spec.stderr).toContain("1 pass")
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}, 60_000)

test("skill-native workflow: baba open <name>, baba open <path>, singleton tabs, and sub-route --gen CAS on proxied UI edits", async () => {
  const cleanRepo = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-repo-")))
  const isolatedHome = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-home-")))
  const adhocDir = realpathSync(mkdtempSync(join(tmpdir(), "baba-adhoc-skill-")))
  const env = {
    ...process.env,
    HOME: isolatedHome,
    BABAVOSS_HOME: join(isolatedHome, ".baba/.state"),
    CLAUDE_CODE_SESSION_ID: "skill-native-sess",
    CODEX_THREAD_ID: "",
    ANTIGRAVITY_CONVERSATION_ID: "",
  }
  const babaCmd = (args: string[], cwd = cleanRepo) =>
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8", env })

  try {
    // 1. Scaffold a skill with a sub-route whose mutations do NOT change `/` summary.
    const made = babaCmd(["new", "brief-board", "--from", `file:${checkout}`])

    expect(made.status, made.stderr).toBe(0)
    const surfDir = join(cleanRepo, ".agents/skills/brief-board/surface")

    writeFileSync(
      join(surfDir, "src/surface.ts"),
      `import { action, surface, view, type Update } from "babavoss/core/index.ts"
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
  description: "Brief board with sub-route detail.",
  init: () => ({ text: "initial" }),
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
})
`
    )

    // 2. `baba open brief-board` wakes the session shell in ~/.baba/.state, lazily installs deps, and opens the tab.
    const opened = babaCmd(["open", "brief-board"])

    expect(opened.status, opened.stderr).toBe(0)
    expect(opened.stdout).toMatch(/^agent: [A-Z][a-z]+ [A-Z][a-z]+$/m)
    const pageMatch = /page: (http:\/\/\S+)/.exec(opened.stdout)

    expect(pageMatch).not.toBeNull()
    const page = new URL(pageMatch![1]!)

    expect(existsSync(join(cleanRepo, ".baba"))).toBe(false)
    const sup = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<string, { state: string }>

    expect(sup["brief-board"]?.state).toBe("ready")

    // Re-opening a skill surface focuses its existing singleton tab rather than creating a duplicate.
    const reopened = babaCmd(["open", "brief-board"])

    expect(reopened.status, reopened.stderr).toBe(0)
    const rootJson = (await (await fetch(new URL("/", page), { headers: { accept: "application/json" } })).json()) as { tabs: { surface: string }[] }

    expect(rootJson.tabs.filter((t) => t.surface === "brief-board")).toHaveLength(1)

    // 3. Agent writes to `/brief-board/detail` with current --gen (succeeds, bumps gen).
    const readDetail = babaCmd(["/brief-board/detail"])
    const gen1 = /^gen: (\d+)/m.exec(readDetail.stdout)?.[1]

    expect(gen1).toBeDefined()
    const agentWrite = babaCmd(["--gen", gen1!, "/brief-board/detail", "edit", "text=agent-v1"])

    expect(agentWrite.status, agentWrite.stderr).toBe(0)
    expect(agentWrite.stdout).toContain('text: "initial" → "agent-v1"')
    const gen2 = /gen: (\d+)/.exec(agentWrite.stdout)?.[1]

    expect(Number(gen2)).toBe(Number(gen1) + 1)

    // 4. Person edits `/detail` directly via iframe proxy `POST /_s/brief-board/detail` (note: `/` summary does NOT change!).
    const personEdit = await fetch(new URL("/_s/brief-board/detail", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "edit", args: { text: "person-v2" } }),
    })

    expect(personEdit.status).toBe(200)

    // Wait for child SSE `change` -> Shell `gen-bump` to advance the tab's generation.
    await poll(() => Number(/^gen: (\d+)/m.exec(babaCmd(["/brief-board/detail"]).stdout)?.[1] ?? 0) > Number(gen2), { timeout: 5_000 }).toBe(true)

    // Agent retry with stale gen2 must be refused with 409 AND fresh sub-route view ("person-v2").
    const stale = babaCmd(["--gen", gen2!, "/brief-board/detail", "edit", "text=clobber"])

    expect(stale.status).toBe(1)
    expect(stale.stdout).toContain("stale generation")
    expect(stale.stdout).toContain('text: "person-v2"')

    // 5. `baba open <adhoc-path>` mounts and opens an external skill directory on the fly.
    mkdirSync(adhocDir, { recursive: true })
    const madeAdhoc = babaCmd(["new", "sketch-pad", "--from", `file:${checkout}`], adhocDir)

    expect(madeAdhoc.status, madeAdhoc.stderr).toBe(0)
    const adhocSkill = join(adhocDir, ".agents/skills/sketch-pad")
    const openedAdhoc = babaCmd(["open", adhocSkill])

    expect(openedAdhoc.status, openedAdhoc.stderr).toBe(0)
    const proxiedAdhoc = await fetch(new URL("/_s/sketch-pad/", page), { headers: { accept: "application/json" } })

    expect(proxiedAdhoc.status).toBe(200)
    expect(await proxiedAdhoc.json()).toMatchObject({ title: "Sketch Pad" })
  } finally {
    babaCmd(["sleep"])
    rmSync(cleanRepo, { recursive: true, force: true })
    rmSync(isolatedHome, { recursive: true, force: true })
    rmSync(adhocDir, { recursive: true, force: true })
  }
}, 90_000)
