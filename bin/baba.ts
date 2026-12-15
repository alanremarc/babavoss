#!/usr/bin/env bun
// baba, the evergreen CLI & shell host: opens discovered skill surfaces or any surface path in the active chat session,
// scaffolds new UI-capable skills (`baba new`), installs the bundled tribe skill (`baba skill`) and remote/local skills
// (`baba add`), starts the session shell, and operates the session board.
// A board command, the one an agent runs most, loads only the board's client: the rest is imported by the command that runs it.
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { BABA_GUIDE, bv, harnessSession, liftAs, memberIn, resolveSessionId, validateSessionId } from "../framework/runtime/bv/bv.ts"
import { NAME, RESERVED } from "../framework/runtime/provision.ts"
import { saidName } from "../framework/core/session.ts"
import { joinSession, sessionName } from "../framework/runtime/state/names.ts"
import { REPOSITORY, VERSION } from "../framework/runtime/update.ts"

const BOARD_VERBS = new Set(["wait", "sleep", "close", "restart", "follow"])
const isBoard = (arg: string | undefined) => arg !== undefined && (arg.startsWith("/") || arg === "-e" || arg === "--gen" || BOARD_VERBS.has(arg))

class Refusal extends Error {}

const refuse = (message: string): never => {
  throw new Refusal(message)
}

const ROOT = join(import.meta.dir, "../framework/tribe/scripts/open.ts")
const FRONT = join(import.meta.dir, "../framework/tribe/scripts/front.ts")
const BUNDLED_SKILL = join(import.meta.dir, "../skill")
const manifest = () => import("../framework/runtime/manifest.ts")
const SKILL_NAME = "tribe"
const BY_HAND = "by-hand"

const isExplicitPath = (raw: string): boolean =>
  raw === "." || raw === ".." || raw.startsWith("/") || raw.startsWith("./") || raw.startsWith("../") || raw.startsWith("~/") || raw.includes("/")

/** Extracts `--session ID` from anywhere in `argv` before `-e`, and `--as NAME`, returning them and the remaining args. */
function extractSession(argv: string[]): { explicitSession?: string; as?: string; rest: string[] } {
  const rest = [...argv]
  const evalIdx = rest.indexOf("-e")
  const sIdx = rest.indexOf("--session")
  const has = sIdx >= 0 && (evalIdx < 0 || sIdx < evalIdx)

  if (has && (sIdx + 1 >= rest.length || !rest[sIdx + 1])) refuse("--session requires ID")

  const id = has ? rest.splice(sIdx, 2)[1] : undefined

  try {
    const as = liftAs(rest)

    return { explicitSession: id === undefined ? undefined : validateSessionId(id), as, rest }
  } catch (error) {
    throw new Refusal(error instanceof Error ? error.message : String(error))
  }
}

/** Resolves the session for `open` / `start`: rejects conflicting harness env vars, defaults to `by-hand` if none. */
function resolveStartSession(explicitSession?: string): string {
  try {
    return resolveSessionId(explicitSession) ?? BY_HAND
  } catch (error) {
    throw new Refusal(error instanceof Error ? error.message : String(error))
  }
}

async function create(args: string[]) {
  const remaining = [...args]
  const globalIdx = remaining.indexOf("--global")
  const isGlobal = globalIdx >= 0

  if (isGlobal) remaining.splice(globalIdx, 1)

  const fromIdx = remaining.indexOf("--from")
  const from = fromIdx >= 0 ? (remaining.splice(fromIdx, 2)[1] ?? refuse("baba new NAME [--global] [--from SPEC]")) : undefined
  const [name] = remaining

  if (!name || remaining.length > 1 || !NAME.test(name) || RESERVED.includes(name)) {
    throw new Refusal(`a surface's name is lowercase kebab-case, such as month-close, and not ${RESERVED.join(" or ")}`)
  }

  const [{ findProject }, { createCleanSurface }] = await Promise.all([manifest(), import("../framework/tribe/src/scaffold.ts")])
  const projectRoot = findProject(process.cwd()).root
  const babavossSpec = from ?? `github:${REPOSITORY}#v${VERSION}`
  const created = createCleanSurface(projectRoot, name, {
    global: isGlobal,
    babavossSpec,
  })

  console.log(`made ${created.skillDir}\nopen with: baba open ${name}`)
}

/** The name this skill was installed under before it was named tribe: `baba skill` removes that copy where it is ours. */
const FORMER_SKILL = "baba"

/** Removes a skill installed under the former name, only where its SKILL.md names it so: another skill there is kept. */
function removeFormer(skills: string): string | undefined {
  const dest = join(skills, FORMER_SKILL)
  const entry = lstatSync(dest, { throwIfNoEntry: false })
  let ours = false

  try {
    ours = new RegExp(`^name: ${FORMER_SKILL}$`, "m").test(readFileSync(join(dest, "SKILL.md"), "utf8"))
  } catch {}
  // A link left dangling where its copy is gone was ours too: the former install linked .claude to .agents.
  if (!entry || (!ours && !(entry.isSymbolicLink() && !existsSync(dest)))) return undefined
  rmSync(dest, { recursive: true, force: true })

  return dest
}

async function installBundledSkill(args: string[]) {
  let isProject = false
  let wantClaude = false

  for (const arg of args) {
    if (arg === "--project") isProject = true
    else if (arg === "--claude") wantClaude = true
    else refuse(`unknown option for baba skill: ${arg}\nusage: baba skill [--project] [--claude]`)
  }
  if (!existsSync(join(BUNDLED_SKILL, "SKILL.md"))) {
    throw new Error(`bundled tribe skill not found at ${BUNDLED_SKILL}`)
  }

  const baseRoot = isProject ? (await manifest()).findProject(process.cwd()).root : homedir()
  const agentsSkills = join(baseRoot, ".agents", "skills")
  const claudeRoot = join(baseRoot, ".claude")
  const claudeSkills = join(claudeRoot, "skills")
  const dest = join(agentsSkills, SKILL_NAME)
  const removed = [removeFormer(claudeSkills), removeFormer(agentsSkills)].filter((it) => it !== undefined)

  mkdirSync(agentsSkills, { recursive: true })
  rmSync(dest, { recursive: true, force: true })
  cpSync(BUNDLED_SKILL, dest, { recursive: true })

  const installed = [dest]

  if (wantClaude || existsSync(claudeRoot)) {
    const claudeDest = join(claudeSkills, SKILL_NAME)

    mkdirSync(claudeSkills, { recursive: true })
    try {
      if (lstatSync(claudeDest, { throwIfNoEntry: false })) rmSync(claudeDest, { recursive: true, force: true })
    } catch {}
    try {
      symlinkSync(relative(claudeSkills, dest), claudeDest)
    } catch {
      cpSync(dest, claudeDest, { recursive: true })
    }
    installed.push(claudeDest)
  }

  console.log(`installed tribe skill:\n${installed.map((p) => `  ${p}`).join("\n")}`)
  if (removed.length) console.log(`removed the former baba skill:\n${removed.map((p) => `  ${p}`).join("\n")}`)
}

const copySkillDir = (src: string, dest: string) => {
  mkdirSync(dirname(dest), { recursive: true })
  rmSync(dest, { recursive: true, force: true })
  cpSync(src, dest, {
    recursive: true,
    filter: (entry) => {
      const base = basename(entry)

      return base !== "node_modules" && base !== ".git"
    },
  })
}

async function fetchGithubDir(owner: string, repo: string, subpath: string | undefined, workDir: string): Promise<string> {
  const url = `https://github.com/${owner}/${repo}/archive/HEAD.tar.gz`
  const response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) })

  if (!response.ok) throw new Error(`failed to fetch ${owner}/${repo} from GitHub (HTTP ${response.status})`)

  const archive = join(workDir, "repo.tar.gz")
  const extracted = join(workDir, "extracted")

  mkdirSync(extracted, { recursive: true })
  writeFileSync(archive, new Uint8Array(await response.arrayBuffer()))

  const untar = Bun.spawnSync(["tar", "-xzf", archive, "-C", extracted], { stdio: ["ignore", "pipe", "pipe"] })

  if (untar.exitCode !== 0) throw new Error(`failed to extract archive from ${owner}/${repo}: ${untar.stderr.toString().trim()}`)

  const roots = readdirSync(extracted).filter((entry) => statSync(join(extracted, entry)).isDirectory())

  if (!roots.length) throw new Error(`empty archive from ${owner}/${repo}`)

  const repoRoot = join(extracted, roots[0]!)

  return subpath ? join(repoRoot, subpath) : repoRoot
}

async function addSkill(args: string[]) {
  let isGlobal = false
  let noInstall = false
  let fromDir: string | undefined
  const positional: string[] = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!

    if (arg === "--global") isGlobal = true
    else if (arg === "--no-install") noInstall = true
    else if (arg === "--from") {
      const next = args[++i]

      if (!next) refuse("--from requires a local directory")
      fromDir = next
    } else if (arg.startsWith("-")) {
      refuse(`unknown option for baba add: ${arg}\nusage: baba add <name-or-repo> [--global] [--no-install] [--from DIR]`)
    } else {
      positional.push(arg)
    }
  }

  const target = positional[0]

  if (positional.length > 1 || (!target && !fromDir)) {
    refuse("usage: baba add <name-or-repo> [--global] [--no-install] [--from DIR]")
  }

  let tempDir: string | undefined

  try {
    let sourceDir: string
    let skillName: string

    if (fromDir !== undefined) {
      const resolvedFrom = resolve(process.cwd(), fromDir.startsWith("~/") ? join(homedir(), fromDir.slice(2)) : fromDir)

      if (!existsSync(resolvedFrom) || !statSync(resolvedFrom).isDirectory()) {
        throw new Refusal(`skill source directory not found: ${fromDir}`)
      }
      if (target && existsSync(join(resolvedFrom, "skills", target))) {
        sourceDir = join(resolvedFrom, "skills", target)
        skillName = target
      } else if (target && existsSync(join(resolvedFrom, target))) {
        sourceDir = join(resolvedFrom, target)
        skillName = target
      } else {
        sourceDir = resolvedFrom
        skillName = target ?? basename(resolvedFrom)
      }
    } else {
      const raw = target!.replace(/^(?:github:|https?:\/\/github\.com\/)/i, "").replace(/\/+$/, "")

      tempDir = mkdtempSync(join(tmpdir(), "baba-add-"))
      if (NAME.test(raw)) {
        const [owner, repo] = REPOSITORY.split("/")

        skillName = raw
        sourceDir = await fetchGithubDir(owner!, repo!, `skills/${raw}`, tempDir)
      } else {
        const parts = raw.split("/").filter(Boolean)

        if (parts.length < 2) refuse(`invalid skill specifier "${target}": use a skill name (e.g. canvas) or owner/repo[/subpath]`)

        const [owner, repo, ...sub] = parts
        const subpath = sub.length ? sub.join("/") : undefined

        sourceDir = await fetchGithubDir(owner!, repo!, subpath, tempDir)
        skillName = (sub.at(-1) ?? repo!).toLowerCase()
      }
    }

    if (!NAME.test(skillName) || RESERVED.includes(skillName)) {
      throw new Refusal(`a skill's name must be lowercase kebab-case and not ${RESERVED.join(" or ")}: got "${skillName}"`)
    }
    if (!existsSync(sourceDir) || !statSync(sourceDir).isDirectory()) {
      throw new Error(`skill "${skillName}" was not found at ${sourceDir}`)
    }
    if (!existsSync(join(sourceDir, "SKILL.md")) && !existsSync(join(sourceDir, "surface"))) {
      throw new Error(`directory at ${sourceDir} has neither SKILL.md nor surface/`)
    }

    const baseRoot = isGlobal ? homedir() : (await manifest()).findProject(process.cwd()).root
    const dest = join(baseRoot, ".agents", "skills", skillName)

    copySkillDir(sourceDir, dest)

    const surfaceDir = join(dest, "surface")

    if (!noInstall && existsSync(join(surfaceDir, "package.json"))) {
      const installed = Bun.spawnSync([process.execPath, "install"], { cwd: surfaceDir, stdio: ["inherit", "inherit", "inherit"] })

      if (installed.exitCode !== 0) throw new Error(`bun install failed in ${surfaceDir}`)
    }

    console.log(`installed ${skillName} to ${dest}\nopen with: baba open ${skillName}`)
  } finally {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  }
}

/** `baba service`: the front door kept up by the person's service manager, or, with `remove`, by the first command again. */
async function service(args: string[]) {
  const [word, ...more] = args

  if (more.length || (word !== undefined && word !== "remove")) refuse("usage: baba service [remove]")
  boardEnv()

  const { installService, removeService } = await import("../framework/tribe/src/unit.ts")
  const options = { bun: process.execPath, entry: FRONT }

  try {
    if (word === "remove") {
      console.log(`removed ${removeService(options).file}\nthe front door now starts with the first baba command`)

      return
    }

    const { file, front } = await installService(options)

    console.log(`installed ${file}`)
    if (front) console.log(`front door: http://127.0.0.1:${front.port}/  kept up from login on`)
    else console.log("the service is installed, and its front door has not answered yet: see ~/.baba/front.log")
  } catch (error) {
    throw new Refusal(error instanceof Error ? error.message : String(error))
  }
}

function boardEnv(): { command: string } {
  process.env.BABAVOSS_OPEN_ENTRY ??= ROOT
  process.env.BABAVOSS_FRONT_ENTRY ??= FRONT
  process.env.BABAVOSS_HOME ??= join(homedir(), ".baba")
  process.env.BABAVOSS_COMMAND ??= "baba"

  return { command: "baba" }
}

try {
  const argv = process.argv.slice(2)
  const { explicitSession, as, rest } = extractSession(argv)
  const [command, ...args] = rest
  const asFlags = as === undefined ? [] : ["--as", as]

  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(BABA_GUIDE)
  } else if (command === "--version" || command === "-v") {
    console.log(VERSION)
  } else if (command === "new") {
    await create(args)
  } else if (command === "skill") {
    await installBundledSkill(args)
  } else if (command === "add") {
    await addSkill(args)
  } else if (command === "service") {
    await service(args)
  } else if (command === "open") {
    const [target] = args

    if (!target || args.length > 1) throw new Refusal("usage: baba open <name-or-path> [--session ID]")

    const activeSession = resolveStartSession(explicitSession)
    const sessionFlags = ["--session", activeSession, ...asFlags]
    const { command: cmd } = boardEnv()
    const expanded = target.startsWith("~/") ? join(homedir(), target.slice(2)) : target
    // A bare name is a path only where no skill of that name is found and a file or folder of that name is here: the skills
    // are looked for only where there is such a file or folder.
    const local = !isExplicitPath(target) && existsSync(resolve(process.cwd(), target))
    const named = async () => {
      const { discoverSkillSurfaces, findProject } = await manifest()

      return discoverSkillSurfaces(findProject(process.cwd()).root).some((s) => s.name === target)
    }
    const treatAsPath = isExplicitPath(target) || (local && !(await named()))
    const boardArgs = treatAsPath
      ? [...sessionFlags, "/", "open_path", `path=${resolve(process.cwd(), expanded)}`]
      : [...sessionFlags, "/", "open", `surface=${target}`]

    let member: string | undefined

    try {
      member = explicitSession === undefined ? memberIn(activeSession, process.env, as) : undefined
    } catch (error) {
      throw new Refusal(error instanceof Error ? error.message : String(error))
    }

    console.log(`agent: ${saidName(sessionName(activeSession))}`)
    if (member) console.log(`member: ${member}`)
    process.exitCode = await bv(boardArgs, "baba", cmd)
  } else if (command === "join") {
    const [name, member] = args

    if (!name || !member || args.length > 2 || explicitSession !== undefined) throw new Refusal("usage: baba join <session-name> <member-name>")
    if (as !== undefined && as !== member) {
      throw new Refusal(`baba join takes the member's name once: --as ${as} is not ${member}; run baba join ${name} ${member}`)
    }

    let own: string | undefined
    let joined: ReturnType<typeof joinSession>

    try {
      own = harnessSession()
    } catch (error) {
      throw new Refusal(error instanceof Error ? error.message : String(error))
    }
    if (!own) throw new Refusal("baba join is run from an agent's shell: it joins that conversation to another's session")
    try {
      joined = joinSession(own, name, member)
    } catch (error) {
      throw new Refusal(error instanceof Error ? error.message : String(error))
    }

    const { command: cmd } = boardEnv()

    if (joined === "ended" || joined === "unshared") {
      const said = joined === "ended" ? "this conversation is no longer shared" : "nothing in this conversation is shared, and nothing changed"

      console.log(`root of ${saidName(name)}: ${said}; its baba commands act as root`)
      process.exitCode = await bv(["/"], "baba", cmd)
    } else {
      const shared = joined.session === own

      const named = shared ? ["--as", member] : []

      console.log(`member: ${member} of ${saidName(name)}: every baba command here now acts on that session's surfaces`)
      if (shared) console.log(`this conversation is shared: pass --as ${member} on every baba command`)
      // A member's first answer is its desk, the one read it acts on. Where that read fails it reads the whole, and is told why it may have.
      if ((await bv([`/members/${member}`, ...named], "baba", cmd)) === 0) {
        process.exitCode = 0
      } else {
        console.log(`${member} has no desk in this session: root has not enlisted it at /members, or the session's runtime is older and keeps no members`)
        process.exitCode = await bv(["/", ...named], "baba", cmd)
      }
    }
  } else if (command === "start") {
    const activeSession = resolveStartSession(explicitSession)

    // The runtime's entry names the page as the board commands do: Bun.spawnSync passes only what `env` gives it, and `--as`
    // with it, so that its board read in a shared conversation names who runs it.
    boardEnv()
    process.exitCode =
      Bun.spawnSync([process.execPath, ROOT, "--session", activeSession, ...asFlags, ...args], {
        stdio: ["inherit", "inherit", "inherit"],
        env: process.env,
      }).exitCode ?? 1
  } else if (isBoard(command)) {
    const { command: cmd } = boardEnv()
    const boardArgs = [...(explicitSession !== undefined ? ["--session", explicitSession] : []), ...asFlags, ...rest]

    process.exitCode = await bv(boardArgs, "baba", cmd)
  } else {
    throw new Refusal(`unknown command: ${command}\n\n${BABA_GUIDE}`)
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(error instanceof Refusal ? 2 : 1)
}
