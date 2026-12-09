#!/usr/bin/env bun
// baba, the evergreen CLI & shell host: opens discovered skill surfaces or any surface path in the active chat session,
// scaffolds new UI-capable skills (`baba new NAME [--global]`), starts the session shell, and operates the session board.
// Remains backward-compatible with legacy `.baba/` projects (`baba init`, `baba sync`).
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { bv } from "../framework/core/bv/bv.ts"
import { findProject, MANIFEST_FILE } from "../framework/core/manifest.ts"
import { findBaba, NAME, RESERVED, scaffold, STATE_DIR, stateOf, SURFACES_DIR, sync } from "../framework/core/provision.ts"
import { REPOSITORY, VERSION } from "../framework/core/update.ts"
import { createCleanSurface } from "../framework/shell/src/scaffold.ts"

const USAGE = `baba open <name-or-path> [--session ID]
                          open a discovered skill surface by name, or any surface/skill directory by path
baba new NAME [--global] [--from SPEC]
                          scaffold a skill with a live surface in .agents/skills/NAME (or ~/.agents/skills/NAME)
baba start [--session ID] start the session shell (uses the harness session or --session by-hand)
baba [--gen N] PATH [HANDLE arg=val…]
                          read a view or call an action on the session board (also: wait, sleep, restart, follow, -e, help)`
const BOARD_VERBS = new Set(["wait", "sleep", "close", "restart", "follow", "help"])
const isBoard = (arg: string | undefined) =>
  arg !== undefined && (arg.startsWith("/") || arg === "-e" || arg === "--gen" || arg === "--session" || BOARD_VERBS.has(arg))
const TEMPLATE = fileURLToPath(new URL("../template", import.meta.url))

class Refusal extends Error {}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

/** The legacy .baba/ directory when running `baba sync` or legacy `.baba/` commands. */
function found(): string {
  return findBaba(process.cwd()) ?? refuse("there is no .baba/ here or above: make one with `baba init`")
}

const refuse = (message: string): never => {
  throw new Refusal(message)
}
/** The root's door, which opens the session shell. */
const ROOT = fileURLToPath(new URL("../framework/shell/scripts/open.ts", import.meta.url))
/** Without a harness's session, as when the person starts it by hand, the session is this one. */
const BY_HAND = "by-hand"

const hasBabavossAncestor = (fromDir: string): boolean => {
  for (let cursor = resolve(fromDir); ; cursor = dirname(cursor)) {
    if (existsSync(join(cursor, "node_modules", "babavoss"))) return true
    if (cursor === dirname(cursor)) return false
  }
}

const isPathTarget = (raw: string): boolean => {
  if (raw === "." || raw === ".." || raw.startsWith("/") || raw.startsWith("./") || raw.startsWith("../") || raw.startsWith("~/") || raw.includes("/")) {
    return true
  }

  return existsSync(resolve(process.cwd(), raw))
}

function init(args: string[]) {
  const baba = join(process.cwd(), ".baba")
  const at = args.indexOf("--from")
  const initUsage = "baba init [--from SPEC]"
  const from = at < 0 ? undefined : (args[at + 1] ?? refuse(initUsage))
  const rest = at < 0 ? args : [...args.slice(0, at), ...args.slice(at + 2)]

  if (existsSync(join(baba, "package.json"))) throw new Refusal(`${baba} is there already: run \`bun install\` inside it to sync`)
  if (rest.length) throw new Refusal(initUsage)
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
  const remaining = [...args]
  const globalIdx = remaining.indexOf("--global")
  const isGlobal = globalIdx >= 0

  if (isGlobal) remaining.splice(globalIdx, 1)

  const fromIdx = remaining.indexOf("--from")
  const from = fromIdx >= 0 ? (remaining.splice(fromIdx, 2)[1] ?? refuse(USAGE)) : undefined
  const [name] = remaining

  if (!name || remaining.length > 1 || !NAME.test(name) || RESERVED.includes(name)) {
    throw new Refusal(`a surface's name is lowercase kebab-case, such as month-close, and not ${RESERVED.join(" or ")}`)
  }

  // Legacy `.baba/` mode: if inside a legacy `.baba/` project without `--global`, scaffold inside `.baba/surfaces/`.
  const legacyBaba = !isGlobal ? findBaba(process.cwd()) : undefined

  if (legacyBaba && !from) {
    const dir = join(legacyBaba, SURFACES_DIR, name)

    if (existsSync(dir)) throw new Refusal(`${dir} is there already: name the surface otherwise`)
    cpSync(TEMPLATE, dir, { recursive: true, filter: (p) => !basename(p).startsWith(".") })

    const pkgFile = join(dir, "package.json")

    if (existsSync(pkgFile)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, unknown>

        pkg.name = name
        writeFileSync(pkgFile, json(pkg))
      } catch {}
    }

    const manifestFile = join(dirname(legacyBaba), MANIFEST_FILE)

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

    return
  }

  const projectRoot = findProject(process.cwd()).root
  const needsDep = from !== undefined || isGlobal || !hasBabavossAncestor(projectRoot)
  const babavossSpec = from ?? (needsDep ? `github:${REPOSITORY}#v${VERSION}` : undefined)
  const created = createCleanSurface(projectRoot, name, "", {
    global: isGlobal,
    ...(babavossSpec && { babavossSpec }),
  })

  console.log(`made ${created.skillDir}\nopen with: baba open ${name}`)
}

/** The session a root's door is to work in: the harness's where there is one, else the one started by hand. */
const session = () => (process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID || process.env.ANTIGRAVITY_CONVERSATION_ID ? [] : ["--session", BY_HAND])

/** Configures environment defaults for invoking `bv` in either skill-native or legacy `.baba/` mode. */
function boardEnv(): { command: string } {
  const baba = findBaba(process.cwd())

  process.env.BABAVOSS_OPEN_ENTRY ??= ROOT
  if (baba) {
    const project = dirname(baba)
    const pkgBin = join(baba, "node_modules/.bin/baba")

    process.env.BABAVOSS_HOME ??= stateOf(baba)

    return { command: existsSync(pkgBin) ? relative(project, pkgBin) : ".baba/node_modules/.bin/baba" }
  }
  process.env.BABAVOSS_HOME ??= join(homedir(), ".baba", STATE_DIR)
  process.env.BABAVOSS_COMMAND ??= "baba"

  return { command: "baba" }
}

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0)
  throw error
})

try {
  const argv = process.argv.slice(2)
  const [command, ...args] = argv

  if (command === "init") init(args)
  else if (command === "new") create(args)
  else if (command === "open") {
    const rest = [...args]
    const sIdx = rest.indexOf("--session")
    const sessionFlags = sIdx >= 0 ? rest.splice(sIdx, 2) : session()

    if (sIdx >= 0 && sessionFlags.length < 2) throw new Refusal("--session requires ID")

    const [target] = rest

    if (!target || rest.length > 1) throw new Refusal(USAGE)

    const { command: cmd } = boardEnv()
    const expanded = target.startsWith("~/") ? join(homedir(), target.slice(2)) : target
    const boardArgs = isPathTarget(target)
      ? [...sessionFlags, "/", "open_path", `path=${resolve(process.cwd(), expanded)}`]
      : [...sessionFlags, "/", "open", `surface=${target}`]

    process.exitCode = await bv(boardArgs, "baba", cmd)
  } else if (command === "start") {
    process.exitCode =
      Bun.spawnSync([process.execPath, ROOT, ...(args.includes("--session") ? [] : session()), ...args], {
        stdio: ["inherit", "inherit", "inherit"],
      }).exitCode ?? 1
  } else if (command === "sync" && !args.length) {
    const { written } = sync(found())

    if (written.length) console.log(written.map((path) => `synced ${path}`).join("\n"))
  } else if (isBoard(command)) {
    const { command: cmd } = boardEnv()

    process.exitCode = await bv(argv, "baba", cmd)
  } else throw new Refusal(USAGE)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(error instanceof Refusal ? 2 : 1)
}
