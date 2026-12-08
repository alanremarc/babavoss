// The package's command, as a project uses it: init makes .baba/ and provisions skills, new makes a surface from the
// template, provision sets up enabled harnesses (skill-only, plus optional Codex network) and generates the root, and
// start runs the session shell with single-owner floor control and pull-based diffs.
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { TAKE_HEADER } from "../../framework/core/runtime/service.ts"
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
  for (const args of [["init"], ["init", "--from", `file:${checkout}`], ["init", "cursor"]]) {
    expect(run(args, project)).toMatchObject({ status: 2, err: expect.stringContaining("baba init claude codex antigravity") })
    expect(existsSync(baba)).toBe(false)
  }
  expect(run(["init", "cursor"], project).err).toContain("there is no harness cursor")

  const made = run(["init", "claude", "codex", "antigravity", "--from", `file:${checkout}`], project)

  expect(made.status, made.err).toBe(0)
}, 120_000)
afterAll(() => rmSync(project, { recursive: true, force: true }), 60_000)

test("init makes .baba/ as a package that names the framework and provisions skill-only files when installed", () => {
  const pack = JSON.parse(readFileSync(join(baba, "package.json"), "utf8")) as { scripts: Record<string, string>; dependencies: Record<string, string> }

  expect(pack.dependencies).toEqual({ babavoss: `file:${checkout}` })
  expect(pack.scripts.postinstall).toBe("baba provision")
  expect(existsSync(join(baba, "node_modules/babavoss/package.json"))).toBe(true)
  for (const folder of FOLDERS) expect(readFileSync(skill(folder, "baba"), "utf8")).toBe(readFileSync(join(checkout, "skill/SKILL.md"), "utf8"))
  // Skill-only provisioning writes zero hook files.
  expect(existsSync(join(project, ".claude/settings.json"))).toBe(false)
  expect(existsSync(join(project, ".codex/hooks.json"))).toBe(false)
  expect(existsSync(join(project, ".agents/hooks.json"))).toBe(false)
  expect(existsSync(join(project, ".baba/.state/backups"))).toBe(false)
  expect(readFileSync(join(baba, "baba.config.ts"), "utf8")).toContain(
    "claude: { enable: true },\n    codex: { enable: true },\n    antigravity: { enable: true },"
  )
  expect(run(["init", "claude"], project)).toMatchObject({ status: 2, err: expect.stringContaining("is there already") })
})

test("init sets up only the harness named: the others are not enabled, and a shared skill stays while either harness uses it", () => {
  const one = realpathSync(mkdtempSync(join(tmpdir(), "baba-one-")))

  try {
    const made = run(["init", "--from", `file:${checkout}`, "codex"], one)

    expect(made.status, made.err).toBe(0)
    expect(made.out).toContain("set up for Codex.")
    expect(readFileSync(join(one, ".baba/baba.config.ts"), "utf8")).toContain(
      "claude: { enable: false },\n    codex: { enable: true },\n    antigravity: { enable: false },"
    )
    expect(existsSync(join(one, ".agents/skills/baba/SKILL.md"))).toBe(true)
    expect(existsSync(join(one, ".codex/hooks.json"))).toBe(false)
    expect(existsSync(join(one, ".agents/hooks.json"))).toBe(false)
    expect(existsSync(join(one, ".claude"))).toBe(false)
    const file = join(one, ".baba/baba.config.ts")

    writeFileSync(file, readFileSync(file, "utf8").replace("codex: { enable: true }", "codex: { enable: false }").replace("antigravity: { enable: false }", "antigravity: { enable: true }"))
    expect(run(["provision"], join(one, ".baba")).status).toBe(0)
    expect(existsSync(join(one, ".agents/skills/baba/SKILL.md"))).toBe(true)
    writeFileSync(file, readFileSync(file, "utf8").replace("claude: { enable: false }", "claude: { enable: true }").replace("antigravity: { enable: true }", "antigravity: { enable: false }"))
    expect(run(["provision"], join(one, ".baba")).status).toBe(0)
    expect(existsSync(join(one, ".claude/skills/baba/SKILL.md"))).toBe(true)
    expect(existsSync(join(one, ".agents"))).toBe(false)
  } finally {
    rmSync(one, { recursive: true, force: true })
  }
}, 120_000)

test("init leaves .baba/ ready for shadcn's CLI: components.json puts components in components/ui, imported by @/, and names a css file the page never builds", () => {
  const components = JSON.parse(readFileSync(join(baba, "components.json"), "utf8")) as { style: string; tailwind: { css: string; config: string }; aliases: Record<string, string> }
  const tsconfig = () => JSON.parse(readFileSync(join(baba, "tsconfig.json"), "utf8")) as { compilerOptions: { paths?: Record<string, string[]>; strict: boolean } }

  expect(components.style).toBe(JSON.parse(readFileSync(join(checkout, "framework/kit/components.json"), "utf8")).style)
  expect(components.tailwind).toMatchObject({ config: "", css: "components/shadcn.css" })
  expect(components.aliases).toMatchObject({ components: "@/components", ui: "@/components/ui", utils: "@/lib/utils" })
  expect(tsconfig().compilerOptions.paths).toEqual({ "@/*": ["./*"] })
  const older = tsconfig()

  delete older.compilerOptions.paths
  writeFileSync(join(baba, "tsconfig.json"), JSON.stringify(older))
  rmSync(join(baba, "components.json"))
  expect(run(["provision"]).out).toContain("provisioned .baba/components.json")
  expect(tsconfig().compilerOptions).toMatchObject({ strict: true, paths: { "@/*": ["./*"] } })
  expect(existsSync(join(baba, "components.json"))).toBe(true)
  expect(run(["provision"]).out).not.toContain("tsconfig.json")
})

test("new makes a surface from the template, with a passing spec, and the root is generated with it; a surface gets no skill and no file of instructions", () => {
  expect(run(["new", "Month Close"])).toMatchObject({ status: 2, err: expect.stringContaining("kebab-case") })
  expect(run(["new", "baba"])).toMatchObject({ status: 2, err: expect.stringContaining("not baba") })
  for (const name of ["tabs", "activity"]) expect(run(["new", name])).toMatchObject({ status: 2, err: expect.stringContaining(`or ${name}`) })

  const made = run(["new", "month-close"])

  expect(made.status, made.err).toBe(0)
  expect(readdirSync(join(baba, "surfaces/month-close")).sort()).toEqual(["spec", "src", "ui"])
  expect(readFileSync(join(baba, ".root/surfaces.ts"), "utf8")).toContain('"month-close": () => import("../surfaces/month-close/src/surface.ts")')
  expect(readFileSync(join(baba, ".root/main.tsx"), "utf8")).toContain('import * as p0 from "../surfaces/month-close/ui/index.tsx"')
  for (const folder of FOLDERS) expect(existsSync(join(project, folder, "month-close"))).toBe(false)
  expect(run(["new", "month-close"])).toMatchObject({ status: 2, err: expect.stringContaining("is there already") })

  const spec = spawnSync(process.execPath, ["test", "surfaces/month-close"], { cwd: baba, encoding: "utf8" })

  expect(spec.status, spec.stderr).toBe(0)
  expect(spec.stderr).toContain("3 pass")
})

test("a project imports the framework by its entries alone: a new surface's types check, the root's page builds with its styles, and a path not exported does not resolve", () => {
  const out = mkdtempSync(join(tmpdir(), "baba-page-"))
  const page = join(baba, "surfaces/entries/ui/index.tsx")
  const check = () => spawnSync(process.execPath, ["check"], { cwd: baba, encoding: "utf8" })
  const build = () => spawnSync(process.execPath, ["node_modules/babavoss/framework/shell/scripts/build.ts", ".root", out], { cwd: baba, encoding: "utf8" })

  try {
    expect(run(["new", "entries"]).status).toBe(0)
    expect(check().status, check().stdout).toBe(0)

    const built = build()

    expect(built.status, built.stderr).toBe(0)
    expect(readdirSync(out).some((name) => name.endsWith(".css"))).toBe(true)
    writeFileSync(page, `${readFileSync(page, "utf8")}\nimport { cn } from "babavoss/kit/cn.ts"\nexport const merged = cn("a")\n`)
    expect(check().status).not.toBe(0)
    expect(build().stderr).toContain('Could not resolve: "babavoss/kit/cn.ts"')
  } finally {
    rmSync(join(baba, "surfaces/entries"), { recursive: true, force: true })
    rmSync(out, { recursive: true, force: true })
    run(["provision"])
  }
}, 60_000)

test("provision generates the root from the surfaces that are there, from anywhere in the project", () => {
  expect(run(["new", "reel-maker"]).status).toBe(0)
  expect(readFileSync(join(baba, ".root/surfaces.ts"), "utf8")).toContain('"reel-maker": () => import(')
  rmSync(join(baba, "surfaces/reel-maker"), { recursive: true })
  expect(run(["provision"], project).status).toBe(0)
  expect(readFileSync(join(baba, ".root/surfaces.ts"), "utf8")).not.toContain("reel-maker")
  for (const folder of FOLDERS) expect(existsSync(skill(folder, "baba"))).toBe(true)
})

test("a project's own home, .baba/home.tsx, takes the desktop's place in the root's page, and leaves it when it goes", () => {
  const main = () => readFileSync(join(baba, ".root/main.tsx"), "utf8")

  expect(main()).not.toContain("home.tsx")
  writeFileSync(
    join(baba, "home.tsx"),
    'import type { HomeProps } from "babavoss/shell/ui/index.tsx"\n\nexport default function Home({ title, foot }: HomeProps) {\n  return <main>{title}{foot}</main>\n}\n'
  )
  expect(run(["provision"]).status).toBe(0)
  expect(main()).toContain('import Home from "../home.tsx"')
  expect(main()).toContain(" home={Home} />")
  rmSync(join(baba, "home.tsx"))
  expect(run(["provision"]).status).toBe(0)
  expect(main()).not.toContain("home={Home}")
})

test("a surface's own stylesheet joins the root's page after the shell's, scoped to its tabs, and one whose braces do not balance is left out", () => {
  expect(run(["new", "lane-board"]).status).toBe(0)
  expect(run(["new", "ledger"]).status).toBe(0)

  const styles = () => readFileSync(join(baba, ".root/styles.css"), "utf8")

  expect(styles()).not.toContain("@scope")
  writeFileSync(join(baba, "surfaces/lane-board/ui/styles.css"), ':scope {\n  --lane-idle: var(--border);\n}\n.lane { content: "}"; }\n')
  writeFileSync(join(baba, "surfaces/ledger/ui/styles.css"), ".row { color: red; } } body { color: red; }\n")
  expect(run(["provision"]).status).toBe(0)

  const css = styles()

  expect(css.indexOf('@import "babavoss/shell/ui/styles.css"')).toBeLessThan(css.indexOf("@scope"))
  expect(css).toContain('@source "..";')
  expect(css).toContain('@scope ([data-surface="lane-board"]) {\n:scope {\n  --lane-idle: var(--border);\n}\n.lane { content: "}"; }\n}\n')
  expect(css).toContain("surfaces/ledger/ui/styles.css is left out")
  expect(css).not.toContain("body { color: red; }")
  writeFileSync(join(baba, "surfaces/lane-board/ui/styles.css"), '@source "../../../node_modules/lanes";\n/* @source "commented"; */\n.lane { color: var(--primary); }\n')
  expect(run(["provision"]).status).toBe(0)
  expect(styles()).toContain('@source "..";\n@source "../node_modules/lanes";\n')
  expect(styles()).toContain('@scope ([data-surface="lane-board"]) {\n/* @source "commented"; */\n.lane { color: var(--primary); }\n}\n')
  for (const name of ["lane-board", "ledger"]) rmSync(join(baba, "surfaces", name), { recursive: true })
  expect(run(["provision"]).status).toBe(0)
  expect(styles()).not.toContain("@scope")
})

test("outside any .baba/, the command says to make one", () => {
  expect(run(["provision"], tmpdir())).toMatchObject({ status: 2, err: expect.stringContaining("baba init") })
  expect(run([])).toMatchObject({ status: 2, err: expect.stringContaining("baba new NAME") })
})

const config = (text: string) => writeFileSync(join(baba, "baba.config.ts"), `import { config } from "babavoss/core/config.ts"\n\nexport default config(${text})\n`)

test("provision configures Codex's network in config.toml only where asked, and withdraws disabled harnesses cleanly", () => {
  const toml = join(project, ".codex/config.toml")

  expect(existsSync(toml)).toBe(false)
  mkdirSync(join(project, ".codex"), { recursive: true })
  writeFileSync(toml, 'model = "o3"\n\n[sandbox_workspace_write]\nwritable_roots = ["/tmp"]\n')
  config("{ harnesses: { codex: { enable: true, network: true } } }")
  expect(run(["provision"]).out).toContain(".codex/config.toml: network_access = true added to [sandbox_workspace_write]")
  expect(readFileSync(toml, "utf8")).toStartWith('model = "o3"\n\n[sandbox_workspace_write]\nnetwork_access = true # babavoss:')
  expect(run(["provision"]).out).not.toContain("config.toml")
  config("{ harnesses: { codex: { enable: true } } }")
  expect(run(["provision"]).out).toContain("provisioned .codex/config.toml")
  expect(readFileSync(toml, "utf8")).toBe('model = "o3"\n\n[sandbox_workspace_write]\nwritable_roots = ["/tmp"]\n')
  config("{ harnesses: { codex: { enable: true, network: true } } }")
  writeFileSync(toml, "[sandbox_workspace_write]\nnetwork_access = false\n")
  expect(run(["provision"]).out).toContain("already says whether the sandbox has the network: left as it is")
  rmSync(toml)
  expect(run(["provision"]).status).toBe(0)
  expect(readFileSync(toml, "utf8")).toContain("[sandbox_workspace_write] # babavoss")
  config("{ harnesses: { codex: { enable: true } } }")
  expect(run(["provision"]).out).toContain("provisioned .codex/config.toml")
  expect(existsSync(toml)).toBe(false)

  // Invalid configs fail cleanly without touching files.
  for (const broken of ['{ harnesses: { claude: { enable: "yes" } } }', "{ harnesses: { cursor: { enable: true } } }", "{ harnesses: { codex: { enable: true, colour: 1 } } }"]) {
    config(broken)
    expect(run(["provision"]), broken).toMatchObject({ status: 1, err: expect.stringContaining(".baba/baba.config.ts: ") })
  }
  writeFileSync(join(baba, "baba.config.ts"), "export default {\n")
  expect(run(["provision"])).toMatchObject({ status: 1, err: expect.stringContaining(".baba/baba.config.ts does not load") })

  // Disabling all harnesses withdraws skills cleanly.
  config("{ harnesses: { claude: { enable: false }, codex: { enable: false }, antigravity: { enable: false } } }")
  const withdrawn = run(["provision"])

  expect(withdrawn.out).toContain("withdrew .claude/skills/baba/SKILL.md\nwithdrew .agents/skills/baba/SKILL.md\n")
  expect(existsSync(join(project, ".claude"))).toBe(false)
  expect(existsSync(join(project, ".agents"))).toBe(false)
  expect(run(["provision"]).out).toBe("provisioned .baba/.root\n")
  rmSync(join(baba, "baba.config.ts"))
  expect(run(["provision"]).out).toContain("provisioned .claude/skills/baba/SKILL.md\nprovisioned .agents/skills/baba/SKILL.md\n")
})

test("baba start runs the shell with single-owner floor control, pull diffs, and turn-level undo", async () => {
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: "floor-session", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "" }
  const word = join(project, ".baba/.state/bin/baba")
  const call = (...args: string[]) => spawnSync(word, args, { cwd: project, encoding: "utf8", env })

  expect(run(["new", "desk"]).status).toBe(0)
  try {
    const started = spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start"], { cwd: baba, encoding: "utf8", env })

    expect(started.status, started.stderr).toBe(0)
    const page = new URL(/page: (http:\/\/\S+)/.exec(started.stdout)![1]!)

    expect(call("/", "open", "surface=desk").stdout).toMatch(/\+ \/desk "Greeting" \(tab 1\)/)
    const proposed = call("/desk", "propose", "text=Welcome")

    expect(proposed.status).toBe(0)
    expect(proposed.stdout).toContain('proposed: "Welcome"')
    expect(proposed.stdout).toContain("baba: you hold /desk (1 edit) — run `.baba/.state/bin/baba done /desk` when finished")

    // Browser action without TAKE_HEADER is refused while agent holds /desk.
    const blocked = await fetch(new URL("/desk", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ handle: "accept", args: {} }),
    })

    expect(blocked.status).toBe(409)
    expect(await blocked.json()).toMatchObject({ outcome: "refused", owner: "agent", slot: "/desk" })

    // Browser retries with TAKE_HEADER: reclaims ownership atomically and accepts the greeting.
    const took = await fetch(new URL("/desk", page), {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", [TAKE_HEADER]: "1" },
      body: JSON.stringify({ handle: "accept", args: {} }),
    })

    expect(took.status).toBe(200)
    expect(await took.json()).toMatchObject({ outcome: "written", view: { greeting: "Welcome" } })

    // Agent read and write are refused until explicit resume.
    expect(call("/desk").status).toBe(1)
    expect(call("/desk").stdout).toContain("the person took control of /desk")
    expect(call("/desk", "propose", "text=No").status).toBe(1)

    // Explicit resume clears reclaimed and pulls person's net diff.
    const resumed = call("resume", "/desk")

    expect(resumed.status).toBe(0)
    expect(resumed.stdout).toContain("resumed /desk")
    expect(resumed.stdout).toContain('"hello" → "Welcome"')

    // Turn-level undo reverses person's accept cleanly.
    expect(call("undo", "/desk").status).toBe(0)
    expect(call("/desk").stdout).toContain('greeting: "hello"')
    expect(call("done", "/desk").status).toBe(0)
  } finally {
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start", "close"], { cwd: project, encoding: "utf8", env })
  }
}, 60_000)

test("in dev mode the root starts with the surfaces that load, lists one that does not as broken, and keeps its tabs until its code loads again", async () => {
  const env = { ...process.env, CLAUDE_CODE_SESSION_ID: "broken", CODEX_THREAD_ID: "", ANTIGRAVITY_CONVERSATION_ID: "", BABAVOSS_DEV: "1" }
  const word = join(project, ".baba/.state/bin/baba")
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
    expect(call("/", "open", "surface=desk").stdout).toMatch(/\+ \/desk "Greeting" \(tab 1\)/)

    writeFileSync(code, mended)
    await poll(() => call("/").stdout, { timeout: 20_000 }).toContain('"by-hand"\t"The greeting in use, and one proposed in its place.')
    expect(call("/", "open", "surface=by-hand").status).toBe(0)
    expect(call("/tabs/2", "propose", "text=kept").status).toBe(0)
    writeFileSync(code, `${mended}\nexport const broken = (\n`)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain("tab 2 is broken: the by-hand surface does not load (Unexpected end of file")
    expect(call("/tabs/1").stdout).toContain('greeting: "hello"')
    writeFileSync(code, mended)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain('proposed: "kept"')

    writeFileSync(code, `import { later } from "./later.ts"\n${mended}\nlater()\n`)
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain("./later.ts")
    writeFileSync(missing, "// Made after the surface that imports it.\nexport const later = () => {}\n")
    await poll(() => call("/tabs/2").stdout, { timeout: 20_000 }).toContain('proposed: "kept"')
  } finally {
    rmSync(missing, { force: true })
    writeFileSync(code, mended)
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), "start", "close"], { cwd: project, encoding: "utf8", env })
  }
}, 60_000)

test("Settings adds and removes one harness while keeping TypeScript options and the shared skill", async () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), "baba-settings-harness-")))
  const baba = join(project, ".baba")
  const settings = join(baba, "baba.config.ts")
  const options = join(baba, "harnesses.json")
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(checkout, "bin/baba.ts"), ...args], {
      cwd: project,
      encoding: "utf8",
      env: { ...process.env, BABAVOSS_HOME: join(baba, ".state") },
    })
  const source = "export default { title: 'Fixture', harnesses: { claude: { enable: false }, codex: { enable: false, network: true } } }\n"
  const git = (...args: string[]) =>
    spawnSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", ...args], {
      cwd: project,
      encoding: "utf8",
    })

  try {
    const init = run("init", "antigravity", "--from", `file:${checkout}`)

    expect(init.status, init.stderr).toBe(0)
    writeFileSync(settings, source)
    writeFileSync(join(project, ".gitignore"), "/.baba/harnesses.json\n")
    expect(git("init").status).toBe(0)
    expect(git("add", ".agents/skills/baba/SKILL.md").status).toBe(0)
    expect(git("-c", "core.hooksPath=/dev/null", "commit", "-m", "baseline").status).toBe(0)

    const started = run("start", "--session", "settings-harness", "--setup")
    const page = new URL(/Settings: (\S+)/.exec(started.stdout)![1]!)
    const connectionPage = page.pathname
    const post = (harness: string, on: boolean) =>
      fetch(page, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ handle: "changeHarness", args: { harness, on } }),
      })
    const read = async () => (await fetch(new URL(connectionPage, page), { headers: { accept: "application/json" } })).json()
    const card = async () => (await read()).connection?.hooks.find((hook: { name: string }) => hook.name === "codex")
    const state = async () => (await card())?.status

    await poll(state).toBe("disabled")
    expect((await card()).files).toEqual([
      { path: ".baba/harnesses.json", tracking: "untracked", status: "absent" },
      { path: ".codex/config.toml", tracking: "untracked", status: "absent" },
      { path: ".agents/skills/baba/SKILL.md", tracking: "tracked", status: "clean" },
    ])
    const agent = spawnSync(join(baba, ".state/bin/baba"), ["--session", "settings-harness", connectionPage, "changeHarness", "harness=codex", "on=true"], {
      cwd: project,
      encoding: "utf8",
    })

    expect(agent.stdout).toContain("Change harness connections from Baba Settings.")
    expect(existsSync(options)).toBe(false)

    expect((await post("codex", true)).status).toBe(200)
    await poll(state).toBe("configured")
    expect((await card()).files).toEqual([
      { path: ".baba/harnesses.json", tracking: "ignored", status: "not-applicable" },
      { path: ".codex/config.toml", tracking: "untracked", status: "dirty" },
      { path: ".agents/skills/baba/SKILL.md", tracking: "tracked", status: "clean" },
    ])
    expect(JSON.parse(readFileSync(options, "utf8"))).toEqual({ codex: true })
    expect(readFileSync(join(project, ".codex/config.toml"), "utf8")).toContain("network_access = true")
    expect(run("provision").status).toBe(0)

    expect((await post("codex", false)).status).toBe(200)
    await poll(state).toBe("disabled")
    expect(JSON.parse(readFileSync(options, "utf8"))).toEqual({ codex: false })
    expect(existsSync(join(project, ".codex/config.toml"))).toBe(false)
    expect(existsSync(join(project, ".agents/skills/baba/SKILL.md"))).toBe(true)
    expect(readFileSync(settings, "utf8")).toBe(source)
  } finally {
    if (existsSync(baba)) run("start", "--session", "settings-harness", "close")
    rmSync(project, { recursive: true, force: true })
  }
}, 60_000)
