// The package's command, as a project uses it: zero-arg init makes .baba/ and syncs skills, new makes a surface from
// the template (discovered dynamically with no .root/ codegen), build synthesizes the UI in memory, and start / `/`
// runs the session shell with per-tab generation CAS and pull-based diffs.
import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { poll } from "../support/poll.ts"

const checkout = fileURLToPath(new URL("../..", import.meta.url))
const project = realpathSync(mkdtempSync(join(tmpdir(), "baba-")))
const baba = join(project, ".baba")
const FOLDERS = [".claude/skills", ".agents/skills"]
const run = (args: string[], cwd = baba) => {
  const result = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], { cwd, encoding: "utf8" })

  return { status: result.status, out: result.stdout, err: result.stderr }
}
const skill = (folder: string, name: string) => join(project, folder, name, "SKILL.md")

beforeAll(() => {
  expect(run(["init", "unexpected"], project)).toMatchObject({ status: 2, err: expect.stringContaining("baba init") })
  expect(existsSync(baba)).toBe(false)

  const made = run(["init", "--from", `file:${checkout}`], project)

  expect(made.status, made.err).toBe(0)
}, 120_000)
afterAll(() => rmSync(project, { recursive: true, force: true }), 60_000)

test("init makes a minimal .baba/ package and syncs skill files with zero hook files, config boilerplate, or .root/", () => {
  const pack = JSON.parse(readFileSync(join(baba, "package.json"), "utf8")) as { scripts: Record<string, string>; dependencies: Record<string, string> }

  expect(pack.dependencies).toEqual({ babavoss: `file:${checkout}` })
  expect(pack.scripts.postinstall).toBe("baba sync")
  expect(existsSync(join(baba, "node_modules/babavoss/package.json"))).toBe(true)
  expect(existsSync(join(baba, "tsconfig.json"))).toBe(true)
  expect(existsSync(join(baba, ".gitignore"))).toBe(true)
  expect(existsSync(join(baba, "baba.config.ts"))).toBe(false)
  expect(existsSync(join(baba, "components.json"))).toBe(false)
  expect(existsSync(join(baba, ".root"))).toBe(false)

  for (const folder of FOLDERS) {
    expect(readFileSync(skill(folder, "baba"), "utf8")).toBe(readFileSync(join(checkout, "skill/SKILL.md"), "utf8"))
    expect(readFileSync(join(project, folder, "baba/references/author.md"), "utf8")).toBe(readFileSync(join(checkout, "skill/references/author.md"), "utf8"))
    expect(readFileSync(join(project, folder, "baba/references/layouts.md"), "utf8")).toBe(readFileSync(join(checkout, "skill/references/layouts.md"), "utf8"))
    expect(readFileSync(join(project, folder, "baba/references/primitives.md"), "utf8")).toBe(readFileSync(join(checkout, "skill/references/primitives.md"), "utf8"))
    expect(readFileSync(join(project, folder, "baba/references/surface.md"), "utf8")).toBe(readFileSync(join(checkout, "skill/references/surface.md"), "utf8"))
    expect(existsSync(join(project, folder, "baba-author"))).toBe(false)
  }
  expect(existsSync(join(project, ".claude/settings.json"))).toBe(false)
  expect(existsSync(join(project, ".codex/hooks.json"))).toBe(false)
  expect(existsSync(join(project, ".agents/hooks.json"))).toBe(false)
  expect(existsSync(join(project, ".baba/.state/backups"))).toBe(false)
  expect(run(["init"], project)).toMatchObject({ status: 2, err: expect.stringContaining("is there already") })
})

test("sync keeps tsconfig paths and project skills up to date idempotently from anywhere in the project", () => {
  const tsconfig = () => JSON.parse(readFileSync(join(baba, "tsconfig.json"), "utf8")) as { compilerOptions: { paths?: Record<string, string[]>; strict: boolean } }

  expect(tsconfig().compilerOptions.paths).toEqual({ "@/*": ["./*"] })
  const older = tsconfig()

  delete older.compilerOptions.paths
  writeFileSync(join(baba, "tsconfig.json"), JSON.stringify(older))
  expect(run(["sync"], project).out).toContain("synced .baba/tsconfig.json")
  expect(tsconfig().compilerOptions).toMatchObject({ strict: true, paths: { "@/*": ["./*"] } })
  expect(run(["sync"], project).out).toBe("")
})

test("new makes a surface from the template, with a passing spec, without generating .root/ or per-surface skills", () => {
  expect(run(["new", "Month Close"])).toMatchObject({ status: 2, err: expect.stringContaining("kebab-case") })
  expect(run(["new", "baba"])).toMatchObject({ status: 2, err: expect.stringContaining("not baba") })
  for (const name of ["tabs", "activity"]) expect(run(["new", name])).toMatchObject({ status: 2, err: expect.stringContaining(`or ${name}`) })

  const made = run(["new", "month-close"])

  expect(made.status, made.err).toBe(0)
  expect(readdirSync(join(baba, "surfaces/month-close")).sort()).toEqual(["package.json", "spec", "src", "ui"])
  expect(existsSync(join(baba, ".root"))).toBe(false)
  for (const folder of FOLDERS) expect(existsSync(join(project, folder, "month-close"))).toBe(false)
  expect(run(["new", "month-close"])).toMatchObject({ status: 2, err: expect.stringContaining("is there already") })

  const spec = spawnSync(process.execPath, ["test", "surfaces/month-close"], { cwd: baba, encoding: "utf8" })

  expect(spec.status, spec.stderr).toBe(0)
  expect(spec.stderr).toContain("3 pass")
})

test("a project imports the framework by its entries alone and builds its page virtually from .baba/ with scoped styles", () => {
  const out = mkdtempSync(join(tmpdir(), "baba-page-"))
  const page = join(baba, "surfaces/entries/ui/index.tsx")
  const check = () => spawnSync(process.execPath, ["check"], { cwd: baba, encoding: "utf8" })
  const build = () => spawnSync(process.execPath, ["node_modules/babavoss/framework/shell/scripts/build.ts", ".", out], { cwd: baba, encoding: "utf8" })

  try {
    expect(run(["new", "entries"]).status).toBe(0)
    expect(run(["new", "ledger"]).status).toBe(0)
    writeFileSync(join(baba, "surfaces/entries/ui/styles.css"), ":scope { --lane-idle: var(--border); }\n.lane { content: \"}\"; }\n")
    writeFileSync(join(baba, "surfaces/ledger/ui/styles.css"), ".row { color: red; } } body { color: red; }\n")
    expect(check().status, check().stdout).toBe(0)

    const built = build()

    expect(built.status, built.stderr).toBe(0)
    expect(existsSync(join(baba, ".root"))).toBe(false)
    const cssFile = readdirSync(out).find((name) => name.endsWith(".css"))

    expect(cssFile).toBeDefined()
    const css = readFileSync(join(out, cssFile!), "utf8")

    expect(css).toContain("--lane-idle")
    expect(css).not.toContain("body{color:red}")
    expect(css).not.toContain("body { color: red; }")

    writeFileSync(page, `${readFileSync(page, "utf8")}\nimport { cn } from "babavoss/kit/cn.ts"\nexport const merged = cn("a")\n`)
    expect(check().status).not.toBe(0)
    expect(build().stderr).toContain('Could not resolve: "babavoss/kit/cn.ts"')
  } finally {
    rmSync(join(baba, "surfaces/entries"), { recursive: true, force: true })
    rmSync(join(baba, "surfaces/ledger"), { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
  }
}, 60_000)

test("outside any .baba/, the command says to make one", () => {
  expect(run(["sync"], tmpdir())).toMatchObject({ status: 2, err: expect.stringContaining("baba init") })
  expect(run([])).toMatchObject({ status: 2, err: expect.stringContaining("baba new NAME") })
})

test("baba start runs the shell with per-tab generation CAS and pull diffs", async () => {
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: "gen-session", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" }
  const word = join(project, ".baba/node_modules/.bin/baba")
  const call = (...args: string[]) => spawnSync(word, args, { cwd: project, encoding: "utf8", env })

  expect(run(["new", "desk"]).status).toBe(0)
  try {
    // Cold-start auto-open: `.baba/node_modules/.bin/baba /` works on the very first call in a brand-new session without `baba start`.
    const started = call("/")

    expect(started.status, started.stderr).toBe(0)
    expect(existsSync(join(baba, ".state/bin"))).toBe(false)
    expect(existsSync(join(baba, ".root"))).toBe(false)
    const page = new URL(/page: (http:\/\/\S+)/.exec(started.stdout)![1]!)

    expect(call("/", "open", "surface=desk").stdout).toMatch(/\+ \/desk "Greeting" \(tab 1, gen 1\)/)
    // Agent write with matching --gen 1 succeeds and advances to gen 2.
    const proposed = call("--gen", "1", "/desk", "propose", "text=Welcome")

    expect(proposed.status).toBe(0)
    expect(proposed.stdout).toContain('proposed: "Welcome"')
    expect(proposed.stdout).toContain("gen: 2")

    // Browser action succeeds immediately without any confirmation header, bumping gen to 3.
    const accepted = await fetch(new URL("/desk", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "accept", args: {} }),
    })

    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({ outcome: "written", view: { greeting: "Welcome" } })

    // Agent write with stale --gen 2 is refused with the person's net diff, refreshed view, and current gen 3.
    const stale = call("--gen", "2", "/desk", "propose", "text=No")

    expect(stale.status).toBe(1)
    expect(stale.stdout).toContain("changed by the person:")
    expect(stale.stdout).toContain('"hello" → "Welcome"')
    expect(stale.stdout).toContain("gen: 3")
    expect(stale.stdout).toContain("stale generation for /desk (passed 2, current is 3)")

    // Agent retries with --gen 3 and succeeds (gen: 4).
    const retry = call("--gen", "3", "/desk", "propose", "text=Next")

    expect(retry.status).toBe(0)
    expect(retry.stdout).toContain('proposed: "Next"')
    expect(retry.stdout).toContain("gen: 4")
  } finally {
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start", "close"], { cwd: project, encoding: "utf8", env })
  }
}, 60_000)

test("in dev mode the root discovers surfaces dynamically, lists one that does not load as broken, and keeps its tabs until its code loads again", async () => {
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: "broken", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "", BABAVOSS_DEV: "1" }
  const word = join(project, ".baba/node_modules/.bin/baba")
  const call = (...args: string[]) => spawnSync(word, args, { cwd: project, encoding: "utf8", env })

  expect(run(["new", "by-hand"]).status).toBe(0)
  const code = join(baba, "surfaces/by-hand/src/surface.ts")
  const missing = join(baba, "surfaces/by-hand/src/later.ts")
  const mended = readFileSync(code, "utf8")

  writeFileSync(code, `${mended}\nthrow new Error("not configured")\n`)
  try {
    const started = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start"], { cwd: baba, encoding: "utf8", env })

    expect(started.status, started.stderr).toBe(0)
    expect(started.stdout).toContain('"by-hand"\t\t"the by-hand surface does not load (not configured, at .baba/surfaces/by-hand/src/surface.ts:')
    expect(started.stdout).toContain('"desk"\t"The greeting in use, and one proposed in its place.')
    expect(call("/", "open", "surface=desk").stdout).toMatch(/\+ \/desk "Greeting" \(tab 1, gen 1\)/)

    writeFileSync(code, mended)
    await poll(() => call("/").stdout, { timeout: 20_000 }).toContain('"by-hand"\t"The greeting in use, and one proposed in its place.')
    expect(call("/", "open", "surface=by-hand").status).toBe(0)
    expect(call("--gen", "1", "/tabs/2", "propose", "text=kept").status).toBe(0)
    writeFileSync(code, `${mended}\nexport const broken = (\n`)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain("tab 2 is broken: the by-hand surface does not load (Unexpected end of file")
    expect(call("/tabs/1").stdout).toContain('greeting: "hello"')
    writeFileSync(code, mended)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain('proposed: "kept"')

    writeFileSync(code, `import { later } from "./later.ts"\n${mended}\nlater()\n`)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain("./later.ts")
    writeFileSync(missing, "// Made after the surface that imports it.\nexport const later = () => {}\n")
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain('proposed: "kept"')

    // Dynamically added surface is discovered in dev mode with zero provision step.
    expect(run(["new", "live-added"]).status).toBe(0)
    await poll(() => call("/").stdout, { timeout: 20_000 }).toContain('"live-added"\t"The greeting in use, and one proposed in its place.')
    rmSync(join(baba, "surfaces/live-added"), { recursive: true, force: true })
  } finally {
    rmSync(missing, { force: true })
    rmSync(join(baba, "surfaces/live-added"), { recursive: true, force: true })
    writeFileSync(code, mended)
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start", "close"], { cwd: project, encoding: "utf8", env })
  }
}, 60_000)

test("baba.json runs declared standalone surface packages in isolated processes with reverse proxy and --gen CAS", async () => {
  const manifestPath = join(project, "baba.json")
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: "manifest-isolated", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" }
  const word = join(project, ".baba/node_modules/.bin/baba")
  const call = (...args: string[]) => spawnSync(word, args, { cwd: project, encoding: "utf8", env })

  writeFileSync(
    manifestPath,
    JSON.stringify({
      title: "Manifest Studio",
      surfaces: {
        desk: "./.baba/surfaces/desk",
      },
    })
  )
  try {
    const rootOut = call("/")

    expect(rootOut.status, rootOut.stderr).toBe(0)
    expect(rootOut.stdout).toContain('"desk"\t"The greeting in use, and one proposed in its place.')
    const page = new URL(/page: (http:\/\/\S+)/.exec(rootOut.stdout)![1]!)

    // Surface is stopped (lazy) before first open.
    const beforeOpen = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<string, { state: string }>

    expect(beforeOpen.desk?.state).toBe("stopped")

    // Opening spawns the child surface process lazily and completes handshake + /_/health.
    const opened = call("/", "open", "surface=desk")

    expect(opened.status, opened.stderr).toBe(0)
    const afterOpen = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<string, { state: string }>

    expect(afterOpen.desk?.state).toBe("ready")

    // Reverse proxy `/_s/desk/` serves the supervised surface's JSON view on the shell's single port.
    const proxied = await fetch(new URL("/_s/desk/", page), { headers: { accept: "application/json" } })

    expect(proxied.status).toBe(200)
    expect(await proxied.json()).toMatchObject({ title: "Greeting", greeting: "hello" })

    // Agent write with current --gen succeeds over the supervisor bridge and bumps gen.
    const tabRead = call("/desk")
    const genMatch = /--gen (\d+)/.exec(tabRead.stdout)

    expect(genMatch).not.toBeNull()
    const g1 = genMatch![1]!
    const wrote = call("--gen", g1, "/desk", "propose", "text=Isolated")

    expect(wrote.status, wrote.stderr).toBe(0)
    expect(wrote.stdout).toContain('proposed: "Isolated"')

    // Proxied browser write succeeds and bumps gen; agent stale --gen is safely refused.
    const accepted = await fetch(new URL("/_s/desk/", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "accept", args: {} }),
    })

    expect(accepted.status).toBe(200)
    expect(await accepted.json()).toMatchObject({ outcome: "written", view: { greeting: "Isolated" } })

    await poll(() => call("/desk").stdout, { timeout: 10_000 }).toContain('greeting: "Isolated"')
    const stale = call("--gen", g1, "/desk", "propose", "text=Stale")

    expect(stale.status).toBe(1)
    expect(stale.stdout).toContain("stale generation")

    // Closing the tab stops the supervised child process cleanly.
    expect(call("/", "close", "n=1").status).toBe(0)
    const afterClose = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<string, { state: string }>

    expect(afterClose.desk?.state).toBe("stopped")
  } finally {
    rmSync(manifestPath, { force: true })
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start", "close"], { cwd: project, encoding: "utf8", env })
  }
}, 60_000)

test("skill-native workflow runs with zero .baba/ or baba.json: baba new, baba open <name>, and baba open <path>", async () => {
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
    // 1. Scaffold a skill with a live surface inside a completely clean repo (zero .baba/, zero baba.json).
    const made = babaCmd(["new", "brief-board", "--from", `file:${checkout}`])

    expect(made.status, made.stderr).toBe(0)
    expect(existsSync(join(cleanRepo, ".agents/skills/brief-board/SKILL.md"))).toBe(true)
    expect(existsSync(join(cleanRepo, ".agents/skills/brief-board/surface/package.json"))).toBe(true)
    expect(existsSync(join(cleanRepo, ".baba"))).toBe(false)
    expect(existsSync(join(cleanRepo, "baba.json"))).toBe(false)

    // 2. `baba open brief-board` auto-wakes the session shell in ~/.baba/.state, lazily installs surface deps, and opens the tab.
    const opened = babaCmd(["open", "brief-board"])

    expect(opened.status, opened.stderr).toBe(0)
    const pageMatch = /page: (http:\/\/\S+)/.exec(opened.stdout)

    expect(pageMatch).not.toBeNull()
    const page = new URL(pageMatch![1]!)

    expect(existsSync(join(cleanRepo, ".baba"))).toBe(false)
    const sup = (await (await fetch(new URL("/_/supervisor", page), { headers: { accept: "application/json" } })).json()) as Record<string, { state: string }>

    expect(sup["brief-board"]?.state).toBe("ready")
    const proxied = await fetch(new URL("/_s/brief-board/", page), { headers: { accept: "application/json" } })

    expect(proxied.status).toBe(200)
    expect(await proxied.json()).toMatchObject({ title: "Brief Board" })

    // 3. `baba open <adhoc-path>` mounts and opens an arbitrary external skill directory on the fly.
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
