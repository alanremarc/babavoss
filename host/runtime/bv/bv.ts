// The session board client: resolves the active session, wakes or reaches the session runtime through service.ts,
// formats CLI reads/calls/wait/restart/sleep/follow, and runs `-e` TypeScript/JavaScript programs against the board.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { ensureFront, findFront, frontPort, holdAt, older, pageAt, type Held } from "../front.ts"
import { VERSION } from "../update.ts"
import { adoptHome } from "../provision.ts"
import { saidName } from "../../../core/session.ts"
import { namedAs, sessionOfName } from "../state/names.ts"
import { baseDir, recordSessionCwd, sessionCwd, stateDir } from "../state/state.ts"
import {
  ACTOR_HEADER,
  ADDRESS_HEADER,
  CALL_ID_HEADER,
  DEAF_MS,
  ENDPOINT_FILE,
  GEN_HEADER,
  GENS_HEADER,
  PROBE_HEADER,
  SERVICE_HEADER,
  STALE_HEADER,
  alive,
  processes,
  serviceClient,
  type Endpoint,
} from "../service.ts"

export { ACTOR_HEADER, CALL_ID_HEADER, DEAF_MS, ENDPOINT_FILE, GEN_HEADER, GENS_HEADER, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER }

/**
 * `front`: the front door that last held the session's port, by its process and its port, and the port it held: while that
 * door runs it holds the same port, which a command then takes without asking it again.
 */
export type OpenRoot = { directory: string; entry: string; state: string; command?: string; page?: string; front?: { pid: number; port: number; held: number } }

export const registryFile = (session: string) => join(process.env.BABAVOSS_HOME ?? join(homedir(), ".baba"), "sessions", session, "open.json")

export const load = <T>(file: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
    throw error
  }
}

export function save(file: string, value: unknown) {
  mkdirSync(join(file, ".."), { recursive: true })

  const temporary = `${file}.${process.pid}.tmp`

  writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 })
  renameSync(temporary, file)
}

/**
 * Registers the root `name`, run by `entry`, in the session's open.json: the directory the session runs in, its first
 * recorded, the entry, its state directory and the command that names it.
 */
export function register(name: string, session: string, entry: string, command: string): void {
  process.env.BABAVOSS_HOME ??= join(homedir(), ".baba")
  if (process.env.BABAVOSS_SETTINGS === undefined) adoptHome()

  const state = stateDir({ name }, { id: session })
  const file = registryFile(session)

  try {
    mkdirSync(process.env.BABAVOSS_HOME, { recursive: true })
    recordSessionCwd(state, process.cwd())

    const roots = load<Record<string, OpenRoot>>(file) ?? {}

    roots[name] = { ...roots[name], directory: sessionCwd(state)!, entry: resolve(entry), state, command }
    save(file, roots)
  } catch {
    throw new Error("cannot register the root in its state folder; allow writing the registry (under a sandbox, in the harness settings)")
  }
}

/** Validates a session ID string. */
export function validateSessionId(session: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(session) || session === "." || session === "..") throw new SyntaxError("invalid session ID")

  return session
}

/**
 * Resolves the active session: an explicit ID (from `--session` or `BABAVOSS_SESSION`), else the harness's own
 * conversation (throwing on conflicting multi-harness env vars). An explicit one that is no session's id but a session's
 * name is refused with that session's id: taken as an id, it would start a new session.
 */
export function resolveSessionId(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const given = explicit ?? (env.BABAVOSS_SESSION?.trim() || undefined)

  if (given === undefined) return harnessSession(env)
  validateSessionId(given)

  const named = existsSync(join(baseDir({ name: "" }, env), "sessions", given)) ? undefined : sessionOfName(given, env)

  if (named !== undefined) throw new SyntaxError(`${given} is a session's name, not its id: --session ${named}`)

  return given
}

/** The harness's own conversation, from its env vars; throwing where two harnesses name one. */
export function harnessSession(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const { CLAUDE_CODE_SESSION_ID: claude, CODEX_THREAD_ID: codex, ANTIGRAVITY_CONVERSATION_ID: antigravity } = env
  const present = [
    ...(claude ? [["CLAUDE_CODE_SESSION_ID", claude] as const] : []),
    ...(codex ? [["CODEX_THREAD_ID", codex] as const] : []),
    ...(antigravity ? [["ANTIGRAVITY_CONVERSATION_ID", antigravity] as const] : []),
  ]

  if (present.length > 1) throw new SyntaxError(`${present.map(([name]) => name).join(" and ")} require --session ID`)

  return present[0] ? validateSessionId(present[0][1]) : undefined
}

/** Lifts `--session ID` from anywhere before `-e`: the session the command acts on. */
export function sessionArgs(args: string[]): { session: string } {
  const evalAt = args.indexOf("-e")
  const at = args.indexOf("--session")
  const explicit = at < 0 || (evalAt >= 0 && at > evalAt) ? undefined : args.splice(at, 2)[1]

  if (at >= 0 && (evalAt < 0 || at < evalAt) && !explicit) throw new SyntaxError("--session requires ID")

  const session = resolveSessionId(explicit)

  if (!session) throw new SyntaxError("run this from an agent's shell or pass --session ID")

  return { session }
}

/** A call's value that names a file: @ and a path, absolute, relative or from home. Text that begins so is given with @-. */
const FILE_ARG = /^@(\/|\.\.?\/|~\/)/
const fileArg = (path: string) => {
  const file = resolve(path.startsWith("~/") ? join(homedir(), path.slice(2)) : path)

  try {
    if (statSync(file).isFile()) return readFileSync(file, "utf8")
  } catch {}
  throw new SyntaxError(`no file at ${file}: a value @PATH is read from that file; give text that begins with @ by name=@- on standard input`)
}

/** A call's name=value words as its inputs: a value @- read from standard input, once; @PATH from that file. */
function inputsOf(values: string[]): Record<string, string> {
  const inputs: Record<string, string> = {}
  let stdin: string | undefined

  for (const value of values) {
    const at = value.indexOf("=")

    if (at < 1) throw new SyntaxError(`call arguments are name=value, each input by its name, as text=Hello: ${JSON.stringify(value)} is not`)

    const text = value.slice(at + 1)

    inputs[value.slice(0, at)] = text === "@-" ? (stdin ??= readFileSync(0, "utf8")) : FILE_ARG.test(text) ? fileArg(text.slice(1)) : text
  }

  return inputs
}

/**
 * The name every call of one program carries, as CALL_ID_HEADER: a caller's own name for its calls, here `program:` and the
 * run's, so the log keeps the program's calls as one move.
 */
export const PROGRAM = "program:"

/** One call of a program as it was answered: done with what it changed, or refused with why. */
export type Answered = { path: string; handle: string; args: Record<string, string>; changed?: string; refused?: string }

/** How many places of one group are named before the rest are elided; the count says how many in all. */
const NAMED = 10

/** Paths that differ only in their last part, as one: /q/issues/{3,5,6}; past NAMED, the first of them and an ellipsis. */
const together = (paths: string[]) => {
  const parts = paths.map((p) => [p.slice(0, p.lastIndexOf("/") + 1), p.slice(p.lastIndexOf("/") + 1)] as const)
  const head = parts[0]![0]
  const tails = parts.map(([, t]) => t)
  const listed = tails.length > NAMED ? [...tails.slice(0, NAMED - 2), "…"] : tails

  return paths.length > 1 && parts.every(([h]) => h === head) ? `${head}{${listed.join(",")}}` : paths.join(" ")
}

/** An answer of the text door split into its own lines and any trailing `gen: N` line. */
const split = (text: string): [string, string | undefined] => {
  const lines = text.trim().split("\n")
  let gen: string | undefined
  const body: string[] = []

  for (const line of lines) {
    if (/^gen: \d+$/.test(line)) gen = line
    else if (line.trim()) body.push(line)
  }

  return [body.join("\n"), gen]
}

/** A call's argument as the summary writes it: a plain word as is, anything else quoted, a long one cut. */
const argument = (value: string) => (/^[\w.,:/@+-]+$/.test(value) ? value : JSON.stringify(value.length > 40 ? `${value.slice(0, 39)}…` : value))

/**
 * The answer to a program's calls, after what it printed: how many were done and refused; the calls done, grouped where
 * the same handle changed the same, each change as the present tells it; each refusal with its inputs and its reason;
 * where the program ended at a refusal, that no call after it was made; and the latest generation line, once.
 */
export function summed(calls: Answered[], stopped = false): string {
  const groups = new Map<string, { handle: string; changed: string; paths: string[] }>()
  const refusals: string[] = []
  let lastGen: string | undefined

  for (const call of calls) {
    const [said, gen] = split(call.refused ?? call.changed ?? "")

    if (gen) lastGen = gen
    if (call.refused !== undefined) {
      refusals.push(`refused: ${call.path} ${[call.handle, ...Object.entries(call.args).map(([k, v]) => `${k}=${argument(v)}`)].join(" ")}: ${said.replace(/^refused: /, "")}`)
      continue
    }

    const changed = said.split("\n").filter(Boolean).join("; ") || "nothing changed"
    const key = `${call.handle}\0${changed}`

    groups.get(key)?.paths.push(call.path) ?? groups.set(key, { handle: call.handle, changed, paths: [call.path] })
  }

  const done = calls.length - refusals.length

  return [
    `${done} call${done === 1 ? "" : "s"} done${refusals.length ? `, ${refusals.length} refused` : ""}`,
    ...[...groups.values()].map((g) => `${together(g.paths)} ${g.handle}${g.paths.length > 1 ? ` ×${g.paths.length}` : ""}: ${g.changed}`),
    ...refusals,
    ...(stopped ? ["the refusal ended the program: no call after it was made"] : []),
    ...(lastGen ? [lastGen] : []),
  ].join("\n")
}

/**
 * A view as a program reads it: its facts as they are, each offered action as `{ handle, args, inputs }`, the handle to
 * call, its fixed args and its open inputs, each input an object, `{ type }` now, so what more an input says of itself
 * later, as a kind or its choices, is a field beside its type and no break.
 */
export function shaped(view: unknown): unknown {
  if (Array.isArray(view)) return view.map(shaped)
  if (!view || typeof view !== "object") return view

  const value = view as Record<string, unknown>

  if (value.kind === "handle" && typeof value.name === "string") {
    const open = (value.open ?? {}) as Record<string, unknown>

    return {
      handle: value.name,
      args: value.args ?? {},
      inputs: Object.fromEntries(Object.entries(open).map(([k, v]) => [k, typeof v === "string" ? { type: v } : v])),
    }
  }

  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shaped(v)]))
}

/** A program's path: one that begins with / as it is, any other under `base`, the path given before -e; `.` and `..` worked out. */
export function under(base: string, path = ""): string {
  const parts: string[] = []

  for (const part of (path.startsWith("/") ? path : `${base}/${path}`).split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }

  return `/${parts.join("/")}`
}

const encodePath = (at: string) => at.split("/").map(encodeURIComponent).join("/")

export const BABA_GUIDE = `baba — babas for Agent Skills: live, stateful UIs an agent and a person share

Babas & skills:
  baba open <name-or-path> [--session ID]        open a discovered skill's baba by name, or any baba/skill directory by path
  baba new NAME [--global] [--from SPEC]         scaffold a skill with a live baba in .agents/skills/NAME (or ~/.agents/skills/NAME)
  baba skill [--project] [--claude]              install the root skill, babavoss, into ~/.agents/skills (or project .agents/skills)
  baba add <name-or-repo> [--global] [--no-install] [--from DIR]
                                                 install a skill with its baba (e.g. explorer, review, owner/repo, owner/repo/path)
  baba start [--session ID]                      start the session shell (uses harness session, BABAVOSS_SESSION, or --session by-hand)
  baba service [remove]                          keep the page's address up from login on, as a user service (systemd, launchd)

Session board:
  baba /                                         read the session board (its places, open tabs, babas, generations, recent person diffs)
  baba PATH                                      read a place, tab or sub-route view (e.g. baba /explorer, baba /skills, baba /settings)
  baba [--gen N] PATH HANDLE name=value…         call an action (optional --gen N refuses if stale; unlocked calls prepend recent diffs;
                                                 text=@- reads stdin, text=@./file.md reads a file)
  baba wait [SECONDS]                            wait for the person or a background baba event, then print what changed
  baba restart                                   restart the session runtime to run changed code
  baba sleep                                     put the session runtime to sleep (state kept; next call wakes it)
  baba follow INSTANCE [SECONDS]                 wait until a draining instance finishes restarting
  baba [PATH] -e - <<'EOF'                       run a JS/TS program from stdin (or -e CODE for a one-liner)
  baba ADDRESS [--gen N] [HANDLE name=value…]    read or act on a baba by its address, page: and a path, from anywhere
  baba --session ID ...                          target an explicit session ID (or set BABAVOSS_SESSION)
  baba --version | -v                            print the babavoss version
  baba --help | -h | help                        print this guide

Programs (-e):
  In a program: await read(path) returns a view as data with offered actions as { handle, args, inputs };
  await call(path, handle, { name: value }) returns what changed and throws on refusal; print(...) writes output.
  A refusal ends the program unless it catches it; the calls before it stay done.
  root.read(path), root.call(path, handle, args), root.wait(seconds), and root.page remain available.`

/** Whether a word is a baba's address, as `page:` and a path name it. */
export const isAddress = (word: string | undefined) => word !== undefined && /^https?:\/\//.test(word)

/**
 * `baba ADDRESS [--gen N] [HANDLE name=value…]`: a baba read or acted on by its address alone, from anywhere, with no
 * session of the caller's and nothing read of the home. The address is the session's page and a path, as one word or as
 * the page and the path (`baba http://127.0.0.1:PORT /NAME ACTION`, as an answer's actions name it). The session answers
 * as it answers its own agent, but keeps no cursor for this caller and tells its own agent what this call changed.
 */
export async function address(argv: string[]): Promise<number> {
  try {
    const args = [...argv]
    const genAt = args.indexOf("--gen")
    let gen: number | undefined

    if (genAt >= 0) {
      const raw = args[genAt + 1]

      if (!raw || !/^\d+$/.test(raw) || Number(raw) < 1) throw new SyntaxError("baba ADDRESS --gen N HANDLE name=value… (N must be a positive integer)")
      gen = Number(raw)
      args.splice(genAt, 2)
    }
    if (args.includes("-e")) throw new SyntaxError("a program (-e) runs in the session's own agent's shell; by address, call one action at a time")

    const [given, ...rest] = args
    let url: URL

    try {
      url = new URL(given!)
    } catch {
      throw new SyntaxError(`not an address: ${given}`)
    }
    // A session answers on this machine only: a call, and a file it carries (name=@PATH), is never sent anywhere else.
    if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      throw new SyntaxError(`not a session's address: ${given} (a session answers at http://127.0.0.1:PORT)`)
    }
    if (rest[0]?.startsWith("/")) {
      const at = new URL(rest.shift()!, url.origin)

      // A path that names a host of its own (`//host/x`, `/\\host/x`) would carry the call there.
      if (at.origin !== url.origin) throw new SyntaxError(`not a path of the session at ${url.origin}: ${at.href}`)
      url = at
    }

    const [handle, ...values] = rest
    const response = await fetch(url, {
      method: handle ? "POST" : "GET",
      headers: { accept: "text/plain", [ADDRESS_HEADER]: url.origin },
      ...(handle && { body: JSON.stringify({ handle, args: inputsOf(values), ...(gen !== undefined && { gen }) }) }),
    }).catch((error: unknown) => {
      throw new Error(`nothing answers at ${url.origin}: ${error instanceof Error ? error.message : String(error)}`)
    })

    console.log(await response.text())

    return response.ok ? 0 : response.status === 400 ? 2 : 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))

    return error instanceof SyntaxError ? 2 : 1
  }
}

export async function bv(argv: string[], selected?: string, command = "baba"): Promise<number> {
  try {
    const args = [...argv]

    if (args[0] === "help" || args[0] === "--help" || args[0] === "-h") {
      console.log(BABA_GUIDE)

      return 0
    }

    const { session } = sessionArgs(args)
    const file = registryFile(session)
    let roots = load<Record<string, OpenRoot>>(file) ?? {}
    let names = Object.keys(roots)

    // Cold-start auto-open: when invoked in an unregistered session, wake the shell root directly. The root this command
    // names is registered here, as its entry would register it; another is registered by its entry, run for it.
    if ((!names.length || (selected && !roots[selected])) && process.env.BABAVOSS_AUTO_OPEN !== "1" && args[0] !== "sleep" && args[0] !== "close") {
      const explicitEntry = process.env.BABAVOSS_OPEN_ENTRY
      const entry = explicitEntry && existsSync(explicitEntry) ? explicitEntry : undefined

      if (entry && selected) {
        register(selected, session, entry, process.env.BABAVOSS_COMMAND ?? command)
        roots = load<Record<string, OpenRoot>>(file) ?? {}
        names = Object.keys(roots)
      } else if (entry) {
        const started = processes().spawnSync(process.execPath, [entry, ...argv], {
          stdio: "inherit",
          env: { ...process.env, BABAVOSS_AUTO_OPEN: "1" },
        })

        return started.status ?? 1
      }
    }

    if (!names.length) {
      console.log("nothing is open in this session; open a root through its skill")

      return 0
    }

    if (!selected && !args.length) {
      console.log(names.map((name) => `${name}: ${roots[name]!.command ?? `baba ${name}`}`).join("\n"))

      return 0
    }

    let name = selected

    if (!name && names.includes(args[0]!)) name = args.shift()
    if (!name && names.length === 1) name = names[0]
    if (!name) {
      console.log(names.map((name) => `${name}: ${roots[name]!.command ?? `baba ${name}`}`).join("\n"))
      if (args.length) throw new SyntaxError("name the root first: baba NAME PATH")

      return 0
    }

    const root = roots[name]

    if (!root) throw new SyntaxError(`root ${name} is not open in this session`)
    // A session keeps the entry it was opened with. Where an update moved that file, the session wakes with the entry this command came with.
    const current = process.env.BABAVOSS_OPEN_ENTRY

    if (name === "baba" && current && !existsSync(root.entry) && existsSync(current)) {
      root.entry = current
      save(file, roots)
    }
    command = root.command ?? name
    // Optional `--gen N` carries the tab's generation for optimistic concurrency on writes (or seeds `-e` programs).
    const evalIdx = args.indexOf("-e")
    const genIdx = args.indexOf("--gen")
    let gen: number | undefined

    if (genIdx !== -1 && (evalIdx === -1 || genIdx < evalIdx)) {
      const raw = args[genIdx + 1]

      if (!raw || !/^\d+$/.test(raw) || Number(raw) < 1) throw new SyntaxError(`${command} --gen N PATH HANDLE name=value… (N must be a positive integer)`)
      gen = Number(raw)
      args.splice(genIdx, 2)
    }
    // A path before -e is the base the program's relative paths are under: `baba /queue -e -`.
    const base = args[1] === "-e" && args[0]?.startsWith("/") ? under("/", args.shift()) : "/"
    const [path, handle, ...values] = args
    let route = path ?? "/?open"
    let method = "GET"
    let body: string | undefined
    const program = path === "-e"

    // A program split into words was cut by the shell where a quote inside it ended the shell's quote: run, it would be a
    // program other than the one written.
    if (program && args.length > 2)
      throw new SyntaxError(
        `the program came as ${args.length - 1} words, not one: a quote inside it ended the shell's. Give it on standard input: ${command} -e - <<'EOF'`
      )
    if (program && !handle) throw new SyntaxError(`${command} [PATH] -e - <<'EOF' with the program on standard input, or ${command} -e CODE`)
    // `close` is the word's old name, kept.
    if (path === "sleep" || path === "close") {
      if (args.length !== 1) throw new SyntaxError(`${command} sleep`)
      route = "/_/close"
      method = "POST"
    } else if (path === "restart") {
      if (args.length !== 1) throw new SyntaxError(`${command} restart`)
      route = "/_/restart"
      method = "POST"
    } else if (path === "follow") {
      if (args.length > 3 || !handle || !/^[0-9a-f]+$/.test(handle) || !Number.isFinite(Number(values[0] ?? 600)) || Number(values[0] ?? 600) < 0)
        throw new SyntaxError(`${command} follow INSTANCE [SECONDS]`)
    } else if (path === "wait") {
      const seconds = handle === undefined ? 600 : Number(handle)

      if (args.length > 2 || !Number.isFinite(seconds) || seconds < 0) throw new SyntaxError(`${command} wait [SECONDS]`)
      route = `/_/wait?seconds=${seconds}`
    } else if (!program && path !== undefined) {
      if (!path.startsWith("/") || path.startsWith("//")) throw new SyntaxError(`${command} [--gen N] PATH [HANDLE name=value…]`)
      route = encodePath(path)
      // A program comes after a path alone: one after a handle, as `/queue add -e -`, is neither a call nor a program.
      if (handle === "-e" || values.includes("-e")) throw new SyntaxError(`-e follows a path alone: ${command} ${path} -e - <<'EOF' with the program`)
      if (handle) {
        method = "POST"
        body = JSON.stringify({ handle, args: inputsOf(values), ...(gen !== undefined && { gen }) })
      }
    }

    const client = serviceClient(root.state, session, root.entry, process.env, {
      command,
      cwd: root.directory,
      name,
      onReplaced: () => console.log(`${name}: the runtime had stopped answering and was started again; its state is kept`),
    })
    // The person's address: the session's own port at the front door, which this command starts where none runs and asks
    // to hold the port; at the runtime's own port where the home has no front door, the door holds none, or the root is not
    // the session's shell, the one the door sends the person to. A door holds a session's port for its life: while the one
    // that last held it runs, at its port, and is no older than this code, the port it held is taken as held.
    let said = name === "baba" ? namedAs(session) : undefined
    const address = async (): Promise<Held | undefined> => {
      if (!said || path === "sleep" || path === "close") return undefined

      const entry = process.env.BABAVOSS_FRONT_ENTRY
      const running = entry && frontPort() !== undefined ? findFront() : undefined
      const kept = root.front

      if (running && kept && kept.pid === running.pid && kept.port === running.port && !older(running.version, VERSION)) return { port: kept.held }

      const front = await ensureFront(entry)
      const held = front ? await holdAt(front, said) : undefined

      const was = JSON.stringify(root.front)

      if (front && held) root.front = { pid: front.pid, port: front.port, held: held.port }
      else delete root.front
      if (JSON.stringify(root.front) !== was) save(file, roots)

      return held
    }
    // The runtime the endpoint file names is asked at once, and proves itself by its answer, while the front door is found;
    // one that is not found is woken first, as it takes the session's name where it has none yet.
    const known = client.known()
    let endpoint = known ?? (await client.ready())

    if (!known && name === "baba") said = namedAs(session)

    const held = await address()
    const pageOf = (e: Endpoint) => (held ? pageAt(held.port) : said ? pageAt(e.port) : `http://127.0.0.1:${e.port}`)
    let page = pageOf(endpoint)
    // Which session a restart or a follow answers for, by its name, so one run in another session's settings is seen at once.
    const whose = said ? `session ${said}, ` : ""

    if (held?.moved) console.log(`the old address http://127.0.0.1:${held.moved}/ is held by another process; old links reach it`)

    // A program names its calls, each by the same name, so the log keeps them as one move.
    const named = path === "-e" ? `${PROGRAM}${crypto.randomUUID().slice(0, 8)}` : undefined
    const request = async (url: string, reqMethod = "GET", reqBody?: string, accept = "text/plain") => {
      const response = await client.request(url, {
        method: reqMethod,
        ...(reqBody !== undefined && { body: reqBody }),
        accept,
        actor: `agent:${session}`,
        ...(named && reqMethod === "POST" && { id: named }),
      })
      const current = client.endpoint()

      if (current) {
        endpoint = current
        page = pageOf(endpoint)
      }

      return response
    }
    // An open and a bare call always name the page; any other answer only when the address is not the one last named. The
    // session's name goes with it: what the page is called in its browser tab, so the person matches this chat to its window.
    const announce = () => {
      if (path === "sleep" || path === "close") return

      const called = said ? `  ${saidName(said)}` : ""

      if (root.page !== page) {
        console.log(`page: ${page}${called ? `${called},` : " "} a new address`)
        root.page = page
        save(file, roots)
      } else if (!path || (path === "/" && (handle === "open" || handle === "open_path"))) console.log(`page: ${page}${called}`)
    }

    /**
     * The program door: the code given runs here, in this command's process, with `read`, `call` and `print` in scope, and
     * `root` as before. It is arbitrary code with this process's file and network access, which is what the agent's own
     * shell, which runs this command, already has: the door adds no reach, and no sandbox.
     */
    if (program) {
      const given = handle === "-" ? readFileSync(0, "utf8") : handle!
      const gens = new Map<string, number>()
      // A tab's generation is kept by its address, /NAME, the first segment of any path in it.
      const canonical = (at: string) => {
        const seg = at.split("/").filter(Boolean)

        return seg.length ? `/${seg[0]}` : "/"
      }
      const rememberGen = (at: string, response: Response) => {
        const all = response.headers.get(GENS_HEADER)

        if (all) {
          try {
            for (const [k, v] of Object.entries(JSON.parse(all) as Record<string, number>)) {
              if (typeof v === "number") gens.set(k, v)
            }
          } catch {}
        }
        const one = response.headers.get(GEN_HEADER)

        if (one && /^\d+$/.test(one)) gens.set(canonical(at), Number(one))
      }

      if (gen !== undefined) gens.set(canonical(base), gen)

      const data = async (at: string, reqMethod = "GET", reqBody?: string) => {
        const response = await request(encodePath(at), reqMethod, reqBody, "application/json")

        if (![200, 404, 409].includes(response.status)) throw new Error(await response.text())

        const result = response.status === 404 ? undefined : await response.json()

        if (response.status === 404) await response.body?.cancel()
        rememberGen(at, response)
        announce()

        return result
      }
      const connected = {
        get page() {
          return page
        },
        read: (at: string) => data(under(base, at)),
        call: (at: string, actionName: string, callArgs: Record<string, unknown>, opts?: { gen?: number }) => {
          const target = under(base, at)
          const useGen = opts?.gen ?? gens.get(canonical(target))

          return data(target, "POST", JSON.stringify({ handle: actionName, args: callArgs, ...(useGen !== undefined && { gen: useGen }) }))
        },
        wait: async (seconds = 600) => {
          const response = await request(`/_/wait?seconds=${seconds}`)
          const text = await response.text()

          announce()

          return text
        },
      }
      const calls: Answered[] = []

      class Refused extends Error {}

      const scope = {
        root: connected,
        read: async (at?: string) => {
          const view = await connected.read(at ?? "")

          return view === undefined ? undefined : shaped(view)
        },
        // As the command's own call: through the text door, values as text the view's types read, answered with what it changed.
        call: async (at: string, actionName: string, callArgs: Record<string, unknown> = {}, opts?: { gen?: number }) => {
          const target = under(base, at)
          const inputs: Record<string, string> = {}

          for (const [k, v] of Object.entries(callArgs)) {
            if (v === undefined) continue
            if (v === null) throw new TypeError(`call argument ${k} cannot be null`)
            inputs[k] = typeof v === "object" ? JSON.stringify(v) : String(v)
          }

          const useGen = opts?.gen ?? gens.get(canonical(target))
          const response = await request(encodePath(target), "POST", JSON.stringify({ handle: actionName, args: inputs, ...(useGen !== undefined && { gen: useGen }) }))
          const text = await response.text()
          const [said] = split(text)

          if (response.ok || response.status === 409) rememberGen(target, response)
          announce()
          calls.push(response.ok ? { path: target, handle: actionName, args: inputs, changed: text } : { path: target, handle: actionName, args: inputs, refused: text })
          if (!response.ok) throw new Refused(`refused: ${target} ${actionName}: ${said.trim().replace(/^refused: /, "")}`)

          return said.trim() || "nothing changed"
        },
        print: (...items: unknown[]) => console.log(items.map((v) => (typeof v === "string" ? v : v === undefined ? "undefined" : JSON.stringify(v))).join(" ")),
      }
      let source = given

      // TypeScript too, its types erased; code the transpiler takes for no module, as one with a return at its top, runs as written.
      try {
        source = new Bun.Transpiler({ loader: "ts", trimUnusedImports: false }).transformSync(given)
      } catch {}

      let failed: unknown

      try {
        await new (Object.getPrototypeOf(async function () {}).constructor)(...Object.keys(scope), source)(...Object.values(scope))
      } catch (error) {
        failed = error
      }

      const stopped = failed instanceof Refused

      if (calls.length) console.log(summed(calls, stopped))
      if (failed !== undefined && !stopped) {
        const why = failed instanceof Error ? failed.message : String(failed)
        // A program given as a word that does not parse was likely cut by a quote inside it, the shell's taking it.
        const cut =
          failed instanceof SyntaxError && handle !== "-"
            ? `; given as one word, a quote inside it may have ended the shell's: give it on standard input, ${command} -e - <<'EOF'`
            : ""

        console.error(`the program failed: ${why}${cut}`)
      }

      return failed === undefined ? 0 : 1
    }

    /**
     * Waits until `instance` let go of the session, and answers with what answers in its place, woken where nothing does;
     * undefined where `instance` still runs after `ms`.
     */
    const after = async (instance: string, ms: number): Promise<Endpoint | undefined> => {
      for (const until = Date.now() + ms; ; await Bun.sleep(100)) {
        const namedEndpoint = load<Endpoint>(join(root.state, ENDPOINT_FILE))

        if (namedEndpoint?.instance !== instance || !alive(namedEndpoint.pid)) break
        if (Date.now() >= until) return undefined
      }
      endpoint = await client.ready()
      page = pageOf(endpoint)

      return endpoint
    }

    if (path === "follow") {
      const seconds = Number(values[0] ?? 600)
      const namedEndpoint = load<Endpoint>(join(root.state, ENDPOINT_FILE))
      const isRunning = !!namedEndpoint && namedEndpoint.instance === handle && alive(namedEndpoint.pid)
      const next = await after(handle!, seconds * 1000)

      if (!next) {
        console.log(`${name}: instance ${handle} still runs after ${seconds}s; follow it again: ${command} follow ${handle}`)

        return 1
      }
      announce()
      console.log(`${name}: ${whose}instance ${handle} ${isRunning ? "restarted" : "is gone"}; instance ${next.instance} answers at ${page}`)

      return 0
    }

    const response = await request(route, method, body)

    // Restarting at once: the answer is given once the instance in its place answers.
    if (path === "restart" && response.status === 200) {
      const was = endpoint.instance!

      console.log(await response.text())

      const next = await after(was, 30_000)

      announce()
      console.log(next ? `${name}: ${whose}instance ${next.instance} answers at ${page}` : `${name}: ${whose}instance ${was} still runs; follow it: ${command} follow ${was}`)

      return next ? 0 : 1
    }
    announce()
    // What the skill does not say: the command's name here, and its words besides a path and a handle.
    if (!path) {
      const where = /^[^\s/]+\//.test(command) ? ", from the project's directory" : ""

      console.log(`command: ${command}${where}; ${command} wait [SECONDS] waits for the person, then tells what changed`)
    }
    // Written straight to the descriptor, not through Node's stdout stream, which costs a command milliseconds to make. A
    // reader that stops early, as `| head -1` does, has had all it asked for: the command ends quietly.
    try {
      const reader = response.body?.getReader()

      for (let read = await reader?.read(); read && !read.done; read = await reader!.read()) await Bun.write(Bun.stdout, read.value)
      await Bun.write(Bun.stdout, "\n")
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPIPE") process.exit(0)
      throw error
    }

    return response.ok ? 0 : response.status === 400 ? 2 : 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))

    return error instanceof SyntaxError ? 2 : 1
  }
}
