#!/usr/bin/env bun
// baba, the package's command: initializes a project's .baba/ package, scaffolds surfaces from the template, syncs the
// project's skill files with the installed package, starts the shell runtime, and operates the session board.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { bv } from "../framework/core/bv/bv.ts"
import { MANIFEST_FILE } from "../framework/core/manifest.ts"
import { findBaba, NAME, RESERVED, scaffold, STATE_DIR, stateOf, SURFACES_DIR, sync } from "../framework/core/provision.ts"
import { REPOSITORY, VERSION } from "../framework/core/update.ts"

const USAGE = `baba init [--from SPEC]   make .baba/ in this directory, install babavoss and sync the baba skill; SPEC overrides the framework version
baba new NAME             make the surface NAME from the template in .baba/surfaces/NAME
baba start [--session ID] start the shell of .baba/ for this session, or the session by-hand outside a harness
baba sync                 sync the baba skill (.claude/skills/baba and .agents/skills/baba) from the installed package
baba [--gen N] PATH [HANDLE arg=val…]
                          read a view or call an action on the session board (also: wait, sleep, close, restart, -e, help)`
const BOARD_VERBS = new Set(["wait", "sleep", "close", "restart", "follow", "help"])
const isBoard = (arg: string | undefined) =>
  arg !== undefined && (arg.startsWith("/") || arg === "-e" || arg === "--gen" || arg === "--session" || BOARD_VERBS.has(arg))
const TEMPLATE = fileURLToPath(new URL("../template", import.meta.url))

class Refusal extends Error {}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** The .baba/ directory the command works on: the one it is run in, or the nearest above. */
function found(): string {
  return findBaba(process.cwd()) ?? refuse("there is no .baba/ here or above: make one with `baba init`")
}

const refuse = (message: string): never => {
  throw new Refusal(message)
}
/** The root's door, which opens the root of a .baba/ in a session. */
const ROOT = fileURLToPath(new URL("../framework/shell/scripts/open.ts", import.meta.url))
/** Without a harness's session, as when the person starts it by hand, the session is this one. */
const BY_HAND = "by-hand"

function init(args: string[]) {
  const baba = join(process.cwd(), ".baba")
  const at = args.indexOf("--from")
  const from = at < 0 ? undefined : (args[at + 1] ?? refuse(USAGE))
  const rest = at < 0 ? args : [...args.slice(0, at), ...args.slice(at + 2)]

  if (existsSync(join(baba, "package.json"))) throw new Refusal(`${baba} is there already: run \`bun install\` inside it to sync`)
  if (rest.length) throw new Refusal(USAGE)
  mkdirSync(join(baba, SURFACES_DIR), { recursive: true })
  writeFileSync(
    join(baba, "package.json"),
    json({
      name: "surfaces",
      version: "0.1.0",
      private: true,
      type: "module",
      scripts: { postinstall: "baba sync" },
      dependencies: { babavoss: from ?? `github:${REPOSITORY}#v${VERSION}` },
    })
  )
  scaffold(baba)
  writeFileSync(join(baba, ".gitignore"), `node_modules\n${STATE_DIR}\n`)

  const install = Bun.spawnSync([process.execPath, "install"], { cwd: baba, stdio: ["ignore", "inherit", "inherit"] })

  if (install.exitCode !== 0) throw new Refusal(`cannot install the framework; allow bun to reach github.com and the package registry, then run: cd '${baba}' && bun install`)
  console.log(`${baba} is made, with no surfaces yet. Run \`.baba/node_modules/.bin/baba /\` to start the shell. How a surface is made: the skill baba.`)
}

function create(args: string[]) {
  const [name] = args
  const baba = found()

  if (!name || !NAME.test(name) || RESERVED.includes(name)) throw new Refusal(`a surface's name is lowercase kebab-case, such as month-close, and not ${RESERVED.join(" or ")}`)

  const dir = join(baba, SURFACES_DIR, name)

  if (existsSync(dir)) throw new Refusal(`${dir} is there already: name the surface otherwise`)
  cpSync(TEMPLATE, dir, { recursive: true, filter: (from) => !basename(from).startsWith(".") })

  const pkgFile = join(dir, "package.json")

  if (existsSync(pkgFile)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>

      pkg.name = name
      writeFileSync(pkgFile, json(pkg))
    } catch {}
  }

  const manifestFile = join(dirname(baba), MANIFEST_FILE)

  if (existsSync(manifestFile)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestFile, "utf8")) as { surfaces?: Record<string, unknown> }

      manifest.surfaces ??= {}
      if (!(name in manifest.surfaces)) {
        manifest.surfaces[name] = `./.baba/${SURFACES_DIR}/${name}`
        writeFileSync(manifestFile, json(manifest))
      }
    } catch {}
  }
  console.log(`made ${dir}`)
}

/** The session a root's door is to work in: the harness's where there is one, else the one started by hand. */
const session = () => (process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID || process.env.ANTIGRAVITY_CONVERSATION_ID ? [] : ["--session", BY_HAND])

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0)
  throw error
})

try {
  const argv = process.argv.slice(2)
  const [command, ...args] = argv

  if (command === "init") init(args)
  else if (command === "new") create(args)
  else if (command === "start") {
    process.exitCode =
      Bun.spawnSync([process.execPath, ROOT, ...(args.includes("--session") ? [] : session()), ...args], {
        stdio: ["inherit", "inherit", "inherit"],
      }).exitCode ?? 1
  } else if (command === "sync" && !args.length) {
    const { written } = sync(found())

    if (written.length) console.log(written.map((path) => `synced ${path}`).join("\n"))
  } else if (isBoard(command)) {
    const baba = found()
    const project = dirname(baba)
    const pkgBin = join(baba, "node_modules/.bin/baba")

    process.env.BABAVOSS_HOME ??= stateOf(baba)
    process.exitCode = await bv(argv, "baba", existsSync(pkgBin) ? relative(project, pkgBin) : ".baba/node_modules/.bin/baba")
  } else throw new Refusal(USAGE)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(error instanceof Refusal ? 2 : 1)
}
