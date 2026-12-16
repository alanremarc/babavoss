// End-to-end tests for the evergreen `baba` CLI: skill scaffolding (`baba new`), zero-config skill discovery,
// isolated process supervision (`baba open <name>` & `baba open <path>`), one tab a baba, sub-route `--gen` CAS
// across proxied browser edits, and a baba's code outside its package, changed, in both modes.
import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "bun:test"
import { REPOSITORY, VERSION } from "../../host/runtime/update.ts"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))

test("baba CLI validates arguments and scaffolds a skill with a passing spec", () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-new-")))
  const run = (args: string[], cwd = repo) => {
    const result = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8" })

    return { status: result.status, out: result.stdout, err: result.stderr }
  }

  try {
    expect(run([])).toMatchObject({ status: 0, out: expect.stringContaining("baba new NAME") })
    expect(run(["--help"])).toMatchObject({ status: 0, out: expect.stringContaining("baba skill") })
    expect(run(["-h"])).toMatchObject({ status: 0, out: expect.stringContaining("baba add") })
    expect(run(["help"])).toMatchObject({ status: 0, out: expect.stringContaining("baba open") })
    expect(run(["--version"])).toMatchObject({ status: 0, out: `${VERSION}\n` })
    expect(run(["-v"])).toMatchObject({ status: 0, out: `${VERSION}\n` })
    expect(run(["new", "Month Close"])).toMatchObject({ status: 2, err: expect.stringContaining("kebab-case") })
    expect(run(["new", "baba"])).toMatchObject({ status: 2, err: expect.stringContaining("not baba") })
    expect(run(["new", "tribe"])).toMatchObject({ status: 2, err: expect.stringContaining("tribe") })
    expect(run(["new", "settings"])).toMatchObject({ status: 2, err: expect.stringContaining("skills or settings") })

    // Always writes `babavoss` dependency even when an ancestor has `node_modules/babavoss`.
    mkdirSync(join(repo, "node_modules/babavoss"), { recursive: true })
    const defaultDep = run(["new", "pinned-dep"])

    expect(defaultDep.status, defaultDep.err).toBe(0)
    const pinnedPkg = JSON.parse(readFileSync(join(repo, ".agents/skills/pinned-dep/baba/package.json"), "utf8")) as {
      dependencies?: Record<string, string>
    }

    expect(pinnedPkg.dependencies?.babavoss).toBe(`github:${REPOSITORY}#v${VERSION}`)

    const made = run(["new", "month-close", "--from", `file:${checkout}`])

    expect(made.status, made.err).toBe(0)
    expect(existsSync(join(repo, ".agents/skills/month-close/SKILL.md"))).toBe(true)
    expect(existsSync(join(repo, ".agents/skills/month-close/baba/package.json"))).toBe(true)
    expect(existsSync(join(repo, ".baba"))).toBe(false)
    expect(run(["new", "month-close"])).toMatchObject({ status: 1, err: expect.stringContaining("already exists") })

    const installed = spawnSync(process.execPath, ["install"], { cwd: join(repo, ".agents/skills/month-close/baba"), encoding: "utf8" })

    expect(installed.status, installed.stderr).toBe(0)

    const spec = spawnSync(process.execPath, ["test"], { cwd: join(repo, ".agents/skills/month-close/baba"), encoding: "utf8" })

    expect(spec.status, spec.stderr).toBe(0)
    expect(spec.stderr).toContain("1 pass")
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}, 60_000)

test("skill-native workflow: baba open <name>, baba open <path>, one tab a baba, and sub-route --gen CAS on proxied UI edits", async () => {
  const cleanRepo = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-repo-")))
  const isolatedHome = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-home-")))
  const adhocDir = realpathSync(mkdtempSync(join(tmpdir(), "baba-adhoc-skill-")))
  const env = {
    ...process.env,
    HOME: isolatedHome,
    BABAVOSS_HOME: join(isolatedHome, ".baba"),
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
    const surfDir = join(cleanRepo, ".agents/skills/brief-board/baba")

    writeFileSync(
      join(surfDir, "src/baba.ts"),
      `import { action, baba, view, type Update } from "babavoss/core"
export type Model = { text: string }
const edit = action({
  name: "edit",
  description: "edit detail text",
  subject: {},
  inputs: { text: "string" },
  update: (_m: Model, { text }): Update<Model, never> => ({ model: { text } }),
})
const peek = action({
  name: "peek",
  description: "quiet UI bookkeeping",
  subject: {},
  inputs: {},
  quiet: true,
  update: (m: Model): Update<Model, never> => ({ model: { ...m } }),
})
const pages = view([edit, peek], {
  "/": () => ({ title: "Brief Board", count: 1 }),
  "/detail": (m) => ({ title: "Detail", text: m.text, edit: edit.bind({}), peek: peek.bind({}) }),
})
export default baba<Model, { kind: "none" }, never>({
  description: "Brief board with sub-route detail.",
  init: () => ({ text: "initial" }),
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => ({ kind: "none" }),
})
`
    )

    // Even if a local directory shares the skill's name, bare `baba open brief-board` opens the discovered skill.
    mkdirSync(join(cleanRepo, "brief-board"), { recursive: true })

    // 2. `baba --session ... open brief-board` works in any flag position and opens the tab cleanly.
    const conflictEnv = { ...env, CODEX_THREAD_ID: "conflict-sess" }
    const conflict = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "open", "brief-board"], {
      cwd: cleanRepo,
      encoding: "utf8",
      env: conflictEnv,
    })

    expect(conflict.status).toBe(2)
    expect(conflict.stdout).not.toContain("page:")
    expect(conflict.stderr).toContain("CLAUDE_CODE_SESSION_ID and CODEX_THREAD_ID")

    const opened = babaCmd(["--session", "skill-native-sess", "open", "brief-board"])

    expect(opened.status, opened.stderr).toBe(0)
    // The session's name goes on the page line, what the page is called in its browser tab; no line names an agent.
    expect(opened.stdout).toMatch(/^page: http:\/\/\S+  [A-Z][a-z]+ [A-Z][a-z]+, a new address$/m)
    expect(opened.stdout).not.toContain("agent:")
    const pageMatch = /page: (http:\/\/\S+)/.exec(opened.stdout)

    expect(pageMatch).not.toBeNull()
    const page = new URL(pageMatch![1]!)

    expect(existsSync(join(cleanRepo, ".baba"))).toBe(false)
    const sup = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<
      string,
      { state: string; routes?: string[] }
    >

    expect(sup["brief-board"]?.state).toBe("ready")
    expect(sup["brief-board"]?.routes).toEqual(["/", "/detail"])

    // Re-opening a skill's baba focuses its one tab rather than creating a duplicate.
    const reopened = babaCmd(["open", "brief-board"])

    expect(reopened.status, reopened.stderr).toBe(0)
    // An open always names the page and its session's name, so the agent can say it again however long ago it first did.
    expect(reopened.stdout).toMatch(/^page: http:\/\/\S+  [A-Z][a-z]+ [A-Z][a-z]+/m)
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

    // An agent points the person at a path inside the skill's tab; a path the baba has not is refused.
    const shown = babaCmd(["/", "show", "at=/brief-board/detail"])

    expect(shown.status, shown.stdout + shown.stderr).toBe(0)
    expect(shown.stdout).toContain("pointed:")
    expect(babaCmd(["/", "show", "at=/brief-board/nope"]).status).not.toBe(0)

    // 4. Quiet action (proxied OR CLI) must NOT bump gen!
    const quietProxy = await fetch(new URL("/_s/brief-board/detail", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "peek", args: {} }),
    })

    expect(quietProxy.status).toBe(200)
    expect(babaCmd(["--gen", gen2!, "/brief-board/detail", "peek"]).stdout).toContain(`gen: ${gen2}`)

    // 5. Person edits `/detail` directly via iframe proxy `POST /_s/brief-board/detail` (note: `/` summary does NOT change!).
    const personEdit = await fetch(new URL("/_s/brief-board/detail", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "edit", args: { text: "person-v2" } }),
    })

    expect(personEdit.status).toBe(200)

    // Synchronous gen bump (ZERO polling needed!): immediate retry with stale gen2 refuses with 409, sub-route diff, and fresh view.
    const stale = babaCmd(["--gen", gen2!, "/brief-board/detail", "edit", "text=clobber"])

    expect(stale.status).toBe(1)
    expect(stale.stdout).toContain("changed by the person:")
    expect(stale.stdout).toContain('text: "agent-v1" → "person-v2"')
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

for (const dev of [false, true]) {
  test(`a baba whose process and page import a file outside its package, the file changed, in ${dev ? "dev" : "normal"} mode: ${
    dev ? "the runtime restarts at once, and both run it" : "/ says its code changed, and both run it once restarted"
  }`, async () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-outside-repo-")))
    const home = realpathSync(mkdtempSync(join(tmpdir(), "baba-outside-home-")))
    const dir = join(repo, ".agents/skills/worded/baba")
    const words = join(repo, "packages/engine/src/words.ts")
    const env = {
      ...process.env,
      HOME: home,
      BABAVOSS_HOME: join(home, ".baba"),
      BABAVOSS_DEV: dev ? "1" : "0",
      CLAUDE_CODE_SESSION_ID: "outside-code-sess",
      CODEX_THREAD_ID: "",
      ANTIGRAVITY_CONVERSATION_ID: "",
    }
    const baba = (args: string[]) => spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd: repo, encoding: "utf8", env }).stdout

    try {
      for (const made of [join(dir, "src"), join(dir, "ui"), join(repo, "packages/engine/src"), join(repo, "node_modules")])
        mkdirSync(made, { recursive: true })
      symlinkSync(checkout, join(repo, "node_modules/babavoss"))
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "worded", private: true, type: "module", baba: { serve: "bun src/serve.ts" } }))
      writeFileSync(words, 'export const word = "engine-one"\n')
      writeFileSync(
        join(dir, "src/serve.ts"),
        `import { serveBaba, baba } from "babavoss/core"
import { word } from "../../../../../packages/engine/src/words.ts"

await serveBaba(
  baba<Record<string, never>, { kind: "none" }, never>({
    description: "Says a word of another package.",
    init: () => ({}),
    update: (model) => ({ model }),
    view: (_model, path) => (path === "/" ? { title: "Worded", word, kept: process.env.BABAVOSS_PROJECT_STATE_DIR ?? "" } : undefined),
    run: async () => {},
    failed: () => ({ kind: "none" }),
  }),
  { ui: new URL("../ui", import.meta.url) }
)
`
      )
      writeFileSync(
        join(dir, "ui/index.tsx"),
        `import { word } from "../../../../../packages/engine/src/words.ts"

export default function Page() {
  return <p>{word}</p>
}
`
      )

      const page = new URL(/page: (http:\/\/\S+)/.exec(baba(["open", "worded"]))![1]!)
      // A session hands its baba a directory of the project's own, under the home and never in the repository.
      const kept = /kept: "([^"]+)"/.exec(baba(["/worded"]))?.[1] ?? ""

      expect(kept.startsWith(join(home, ".baba", "projects") + "/")).toBe(true)
      expect(kept.endsWith(join("babas", "worded"))).toBe(true)
      /** The script of the baba's page, as a browser is given it. */
      const script = async () => {
        const html = await (await fetch(new URL("/_s/worded/", page), { headers: { accept: "text/html" } })).text()

        return (await fetch(new URL(/\/_s\/worded\/_\/[^"]+\.js/.exec(html)![0], page))).text()
      }

      expect(baba(["/worded"])).toContain('word: "engine-one"')
      expect(await script()).toContain("engine-one")
      writeFileSync(words, 'export const word = "engine-two"\n')
      if (!dev) {
        await poll(() => baba(["/"])).toContain("code: changed on disk since instance")
        expect(baba(["/worded"])).toContain('word: "engine-one"')
        expect(baba(["restart"])).toContain("answers")
      }
      await poll(() => baba(["/worded"]), { timeout: 10_000 }).toContain('word: "engine-two"')
      expect(await script()).toContain("engine-two")
    } finally {
      baba(["sleep"])
      rmSync(repo, { recursive: true, force: true })
      rmSync(home, { recursive: true, force: true })
    }
  }, 60_000)
}

test("baba skill installs the root skill babavoss's text, never its baba, globally or per-project, links ~/.claude when present, and removes the former baba and tribe skills", () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-cmd-repo-")))
  const home = realpathSync(mkdtempSync(join(tmpdir(), "baba-skill-cmd-home-")))
  const env = { ...process.env, HOME: home }
  const run = (args: string[]) => spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd: repo, encoding: "utf8", env })

  try {
    // The former install: a copy named tribe in .agents, linked from .claude. A project's own skill in that place is kept.
    mkdirSync(join(home, ".agents/skills/tribe"), { recursive: true })
    writeFileSync(join(home, ".agents/skills/tribe/SKILL.md"), "---\nname: tribe\ndescription: old\n---\n")
    mkdirSync(join(home, ".claude/skills"), { recursive: true })
    symlinkSync("../../.agents/skills/tribe", join(home, ".claude/skills/tribe"))
    mkdirSync(join(repo, ".agents/skills/tribe"), { recursive: true })
    writeFileSync(join(repo, ".agents/skills/tribe/SKILL.md"), "---\nname: someone-elses\n---\n")
    // The skill's install under its name before, baba, told by its own words, goes; somebody's own baba skill stays.
    mkdirSync(join(home, ".agents/skills/baba/baba"), { recursive: true })
    writeFileSync(join(home, ".agents/skills/baba/SKILL.md"), "---\nname: baba\ndescription: Use when operating Baba Voss babas\n---\n")
    symlinkSync("../../.agents/skills/baba", join(home, ".claude/skills/baba"))
    mkdirSync(join(repo, ".agents/skills/baba"), { recursive: true })
    writeFileSync(join(repo, ".agents/skills/baba/SKILL.md"), "---\nname: baba\ndescription: someone else's\n---\n")
    const globalInstall = run(["skill"])

    expect(globalInstall.status, globalInstall.stderr).toBe(0)
    expect(readFileSync(join(home, ".agents/skills/babavoss/SKILL.md"), "utf8")).toContain("name: babavoss")
    expect(existsSync(join(home, ".agents/skills/babavoss/references"))).toBe(true)
    expect(existsSync(join(home, ".agents/skills/babavoss/baba"))).toBe(false)
    expect(existsSync(join(home, ".claude/skills/babavoss/SKILL.md"))).toBe(true)
    for (const gone of ["tribe", "baba"]) {
      expect(existsSync(join(home, ".agents/skills", gone))).toBe(false)
      expect(lstatSync(join(home, ".claude/skills", gone), { throwIfNoEntry: false })).toBeUndefined()
    }
    expect(globalInstall.stdout).toContain("installed the root skill, babavoss")
    expect(globalInstall.stdout).toContain("removed former skills")

    const projInstall = run(["skill", "--project", "--claude"])

    expect(projInstall.status, projInstall.stderr).toBe(0)
    expect(existsSync(join(repo, ".agents/skills/babavoss/SKILL.md"))).toBe(true)
    expect(existsSync(join(repo, ".agents/skills/babavoss/baba"))).toBe(false)
    expect(existsSync(join(repo, ".claude/skills/babavoss/SKILL.md"))).toBe(true)
    expect(readFileSync(join(repo, ".agents/skills/tribe/SKILL.md"), "utf8")).toContain("someone-elses")
    expect(readFileSync(join(repo, ".agents/skills/baba/SKILL.md"), "utf8")).toContain("someone else's")
    expect(projInstall.stdout).not.toContain("removed")
  } finally {
    rmSync(repo, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
})

test("baba add installs a skill from a local --from directory into project or --global skills", () => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "baba-add-repo-")))
  const home = realpathSync(mkdtempSync(join(tmpdir(), "baba-add-home-")))
  const env = { ...process.env, HOME: home }
  const run = (args: string[]) => spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd: repo, encoding: "utf8", env })

  try {
    const projectAdd = run(["add", "explorer", "--from", checkout, "--no-install"])

    expect(projectAdd.status, projectAdd.stderr).toBe(0)
    expect(projectAdd.stdout).toContain("open with: baba open explorer")
    expect(existsSync(join(repo, ".agents/skills/explorer/SKILL.md"))).toBe(true)
    expect(existsSync(join(repo, ".agents/skills/explorer/baba/package.json"))).toBe(true)

    const globalAdd = run(["add", "imagine", "--from", checkout, "--global", "--no-install"])

    expect(globalAdd.status, globalAdd.stderr).toBe(0)
    expect(existsSync(join(home, ".agents/skills/imagine/SKILL.md"))).toBe(true)
    expect(existsSync(join(home, ".agents/skills/imagine/baba/package.json"))).toBe(true)
  } finally {
    rmSync(repo, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  }
})
