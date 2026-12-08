#!/usr/bin/env bun
// baba, the package's command: makes a project's .baba/ directory, scaffolds surfaces from the template, starts the
// shell runtime, provisions each enabled harness's skill file and the generated root, and operates the session board.
import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { bv } from "../framework/core/bv/bv.ts"
import { CONFIG_FILE } from "../framework/core/config.ts"
import { ADAPTERS } from "../framework/core/harness/index.ts"
import { findBaba, NAME, provision, RESERVED, ROOT_DIR, scaffold, STATE_DIR, stateOf, SURFACES_DIR, type Provisioned } from "../framework/core/provision.ts"
import { REPOSITORY, VERSION } from "../framework/core/update.ts"

const NAMES = ADAPTERS.map((adapter) => adapter.name)
const USAGE = `baba init HARNESS… [--from SPEC]
                          make .baba/ in this directory, install the framework and install the baba skill for each harness named, ${NAMES.join(" or ")}; SPEC names the framework, a release by default
baba new NAME             make the surface NAME from the template in .baba/surfaces/NAME, and provision
baba start [--session ID] [--setup]
                          start the shell of .baba/ for this session, or the session by-hand outside a harness; --setup opens Settings and prints its address
baba provision            install the baba skill for each enabled harness in .baba/baba.config.ts, withdraw from the others, and generate the root from the surfaces
baba PATH [HANDLE arg=val…]
                          read a view or call an action on the session board (also: --done, done, resume, wait, sleep, close, restart, -e, help)`
const BOARD_VERBS = new Set(["done", "resume", "wait", "sleep", "close", "restart", "follow", "help"])
const isBoard = (arg: string | undefined) =>
  arg !== undefined && (arg.startsWith("/") || arg === "-e" || arg === "--done" || arg === "--session" || BOARD_VERBS.has(arg))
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

const report = ({ written, withdrawn, said }: Provisioned) =>
  console.log([...written.map((path) => `provisioned ${path}`), ...withdrawn.map((path) => `withdrew ${path}`), ...said].join("\n"))

/** What `init` says where no harness is named, or one that is none: it sets up only what it is told to. */
const harnessesNeeded = (wrong: string[]) => {
  const rows = [...ADAPTERS.map((adapter) => [`baba init ${adapter.name}`, adapter.title] as const), [`baba init ${NAMES.join(" ")}`, "all of them"] as const]
  const width = Math.max(24, ...rows.map(([command]) => command.length + 2))

  return (
    `${wrong.length ? `there is no harness ${wrong.join(" or ")}. ` : ""}baba init needs each harness to set up, by its name, and nothing was made:\n` +
    rows.map(([command, what]) => `  ${command.padEnd(width)}${what}`).join("\n") +
    `\nAn agent names the harness it runs in. More can be set up later, in .baba/${CONFIG_FILE}.`
  )
}
const listed = (items: string[]) => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`)

/** The configuration `init` writes: each harness named enabled, each other not, so installing a clone sets up the same. */
const configOf = (names: string[]) =>
  `// This .baba/'s configuration: which harnesses have the baba skill provisioned. After a change, run \`bun run baba provision\` here.\n` +
  `import { config } from "babavoss/core/config.ts"\n\nexport default config({\n  harnesses: {\n` +
  ADAPTERS.map((adapter) => `    ${adapter.name}: { enable: ${names.includes(adapter.name)} },\n`).join("") +
  `  },\n})\n`

function init(args: string[]) {
  const baba = join(process.cwd(), ".baba")
  const at = args.indexOf("--from")
  const from = at < 0 ? undefined : (args[at + 1] ?? refuse(USAGE))
  const names = [...new Set(at < 0 ? args : [...args.slice(0, at), ...args.slice(at + 2)])]
  const wrong = names.filter((name) => !NAMES.includes(name))

  if (existsSync(join(baba, "package.json"))) throw new Refusal(`${baba} is there already: its harnesses are in its ${CONFIG_FILE}, and \`baba provision\` sets them up`)
  if (!names.length || wrong.length) throw new Refusal(harnessesNeeded(wrong))
  mkdirSync(join(baba, SURFACES_DIR), { recursive: true })
  writeFileSync(
    join(baba, "package.json"),
    json({
      name: "surfaces",
      version: "0.1.0",
      private: true,
      type: "module",
      scripts: { postinstall: "baba provision" },
      dependencies: { babavoss: from ?? `github:${REPOSITORY}#v${VERSION}` },
    })
  )
  scaffold(baba)
  writeFileSync(join(baba, CONFIG_FILE), configOf(names))
  writeFileSync(join(baba, ".gitignore"), `node_modules\n${ROOT_DIR}\n${STATE_DIR}\n`)

  const install = Bun.spawnSync([process.execPath, "install"], { cwd: baba, stdio: ["ignore", "inherit", "inherit"] })
  const titles = ADAPTERS.filter((adapter) => names.includes(adapter.name)).map((adapter) => adapter.title)

  if (install.exitCode !== 0) throw new Refusal(`cannot install the framework; allow bun to reach github.com and the package registry, then run: cd '${baba}' && bun install`)
  console.log(
    `${baba} is made, with no surfaces yet, and set up for ${listed(titles)}. Run \`bun run baba start\` in .baba/ (or invoke the baba skill) to start the shell. ` +
      "How a surface is made: the skill baba."
  )
}

async function create(args: string[]) {
  const [name] = args
  const baba = found()

  if (!name || !NAME.test(name) || RESERVED.includes(name)) throw new Refusal(`a surface's name is lowercase kebab-case, such as month-close, and not ${RESERVED.join(" or ")}`)

  const dir = join(baba, SURFACES_DIR, name)

  if (existsSync(dir)) throw new Refusal(`${dir} is there already: name the surface otherwise`)
  cpSync(TEMPLATE, dir, { recursive: true, filter: (from) => !basename(from).startsWith(".") })
  console.log(`made ${dir}`)
  report(await provision(baba))
}

/** The session a root's door is to work in: the harness's where there is one, else the one started by hand. */
const session = () => (process.env.CLAUDE_CODE_SESSION_ID || process.env.CODEX_THREAD_ID || process.env.ANTIGRAVITY_CONVERSATION_ID ? [] : ["--session", BY_HAND])

/** Opens Settings and prints its address. */
const setup = `
  let settings = (await root.read("/")).tabs.find((tab) => tab.surface === "settings")
  if (!settings) {
    const opened = await root.call("/", "open", { surface: "settings" })
    if (opened.outcome !== "written") throw new Error(opened.reason)
    settings = opened.view.tabs.find((tab) => tab.surface === "settings")
  }
  print("Settings: " + root.page + settings.at + "/harnesses")
`

process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(0)
  throw error
})

try {
  const argv = process.argv.slice(2)
  const [command, ...args] = argv

  if (command === "init") init(args)
  else if (command === "new") await create(args)
  else if (command === "start") {
    const at = args.indexOf("--setup")

    if (at !== -1) args.splice(at, 1)
    if (at !== -1 && args.length !== 0 && (args.length !== 2 || args[0] !== "--session")) throw new Refusal(USAGE)
    process.exitCode =
      Bun.spawnSync([process.execPath, ROOT, ...(args.includes("--session") ? [] : session()), ...args, ...(at === -1 ? [] : ["-e", setup])], {
        stdio: ["inherit", "inherit", "inherit"],
      }).exitCode ?? 1
  } else if (command === "provision" && !args.length) report(await provision(found()))
  else if (isBoard(command)) {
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
