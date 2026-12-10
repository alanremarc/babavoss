#!/usr/bin/env bun
// baba, the evergreen CLI & shell host: opens discovered skill surfaces or any surface path in the active chat session,
// scaffolds new UI-capable skills (`baba new NAME [--global]`), starts the session shell, and operates the session board.
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { bv } from "../framework/core/bv/bv.ts"
import { findProject } from "../framework/core/manifest.ts"
import { NAME, RESERVED, STATE_DIR } from "../framework/core/provision.ts"
import { agentNameOf } from "../framework/core/session.ts"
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

class Refusal extends Error {}

const refuse = (message: string): never => {
  throw new Refusal(message)
}

const ROOT = fileURLToPath(new URL("../framework/shell/scripts/open.ts", import.meta.url))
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

  const projectRoot = findProject(process.cwd()).root
  const needsDep = from !== undefined || isGlobal || !hasBabavossAncestor(projectRoot)
  const babavossSpec = from ?? (needsDep ? `github:${REPOSITORY}#v${VERSION}` : undefined)
  const created = createCleanSurface(projectRoot, name, {
    global: isGlobal,
    ...(babavossSpec && { babavossSpec }),
  })

  console.log(`made ${created.skillDir}\nopen with: baba open ${name}`)
}

const session = () => (process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID || process.env.ANTIGRAVITY_CONVERSATION_ID ? [] : ["--session", BY_HAND])

function boardEnv(): { command: string } {
  process.env.BABAVOSS_OPEN_ENTRY ??= ROOT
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

  if (command === "new") create(args)
  else if (command === "open") {
    const rest = [...args]
    const sIdx = rest.indexOf("--session")
    const sessionFlags = sIdx >= 0 ? rest.splice(sIdx, 2) : session()

    if (sIdx >= 0 && sessionFlags.length < 2) throw new Refusal("--session requires ID")

    const [target] = rest

    if (!target || rest.length > 1) throw new Refusal(USAGE)

    const { command: cmd } = boardEnv()
    const activeSession =
      sIdx >= 0
        ? sessionFlags[1]!
        : process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID || process.env.ANTIGRAVITY_CONVERSATION_ID || BY_HAND
    const expanded = target.startsWith("~/") ? join(homedir(), target.slice(2)) : target
    const boardArgs = isPathTarget(target)
      ? [...sessionFlags, "/", "open_path", `path=${resolve(process.cwd(), expanded)}`]
      : [...sessionFlags, "/", "open", `surface=${target}`]

    console.log(`agent: ${agentNameOf(activeSession)}`)
    process.exitCode = await bv(boardArgs, "baba", cmd)
  } else if (command === "start") {
    process.exitCode =
      Bun.spawnSync([process.execPath, ROOT, ...(args.includes("--session") ? [] : session()), ...args], {
        stdio: ["inherit", "inherit", "inherit"],
      }).exitCode ?? 1
  } else if (isBoard(command)) {
    const { command: cmd } = boardEnv()

    process.exitCode = await bv(argv, "baba", cmd)
  } else throw new Refusal(USAGE)
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(error instanceof Refusal ? 2 : 1)
}
