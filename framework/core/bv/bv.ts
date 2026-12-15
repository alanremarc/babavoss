// The session board client: resolves the active session, wakes or reaches the session runtime through service.ts,
// formats CLI reads/calls/wait/restart/sleep/follow, and runs `-e` TypeScript/JavaScript programs against the board.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { setTimeout as sleep } from "node:timers/promises"
import { ensureFront, holdAt, pageAt } from "../runtime/front.ts"
import { joinedOf, namedAs, SESSION_NAME } from "../state/names.ts"
import {
  ACTOR_HEADER,
  CALL_ID_HEADER,
  DEAF_MS,
  ENDPOINT_FILE,
  GEN_HEADER,
  GENS_HEADER,
  PROBE_HEADER,
  SERVICE_HEADER,
  STALE_HEADER,
  alive,
  serviceClient,
  type Endpoint,
} from "../runtime/service.ts"

export { ACTOR_HEADER, CALL_ID_HEADER, DEAF_MS, ENDPOINT_FILE, GEN_HEADER, GENS_HEADER, PROBE_HEADER, SERVICE_HEADER, STALE_HEADER }

export type OpenRoot = { directory: string; entry: string; state: string; command?: string; page?: string }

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

/** Validates a session ID string. */
export function validateSessionId(session: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(session) || session === "." || session === "..") throw new SyntaxError("invalid session ID")

  return session
}

/**
 * Resolves the active session: an explicit ID, else the harness's own conversation (throwing on conflicting multi-harness
 * env vars), or the session that conversation joined with `baba join`.
 */
export function resolveSessionId(explicit?: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (explicit !== undefined) return validateSessionId(explicit)

  const own = harnessSession(env)

  return own && (joinedOf(own, env)?.session ?? own)
}

/**
 * The member this conversation is in `session`, where it joined it; undefined for the session's own conversation. Where the
 * conversation is shared (it joined its own session), `as` names who runs the command: required, `root` for root. Elsewhere
 * `--as root` is taken where the caller is root, and every other `--as` is refused: no refusal tells a member it is root.
 */
export function memberIn(session: string, env: NodeJS.ProcessEnv = process.env, as?: string): string | undefined {
  // Where two harnesses name the conversation, --session chose the session and no join can be told apart.
  const own = (() => {
    try {
      return harnessSession(env)
    } catch {
      return undefined
    }
  })()
  const joined = own ? joinedOf(own, env) : undefined
  const member = joined?.session === session ? joined.member : undefined

  if (!own || joined?.session !== own || session !== own) {
    if (as === undefined) return member
    if (member) throw new SyntaxError(`this conversation joined its session as ${member} and is not shared: its commands run as ${member} without --as`)
    if (as === "root") return undefined
    if (own && joined?.session === own) {
      throw new SyntaxError(`--as ${as} names a member where this conversation is shared, its own session: --session ${session} is another, where it is no member`)
    }

    throw new SyntaxError(
      `--as ${as} names a member of a shared conversation, and this one is not shared: if root started you as ${as}, join first (baba join SESSION ${as}); ` +
        "if you had joined, root has ended sharing and your work here is over: stop and report. Never run the command without --as: it would write as root",
    )
  }
  if (as === undefined) {
    throw new SyntaxError(
      "this conversation is shared: a member passes --as and the name it joined with (baba join SESSION NAME); " +
        "only the agent the person talks to, the one that started you, is root, and it passes --as root",
    )
  }
  if (as === "root") return undefined
  if (!SESSION_NAME.test(as)) throw new SyntaxError("--as takes a member's name: lowercase words joined by hyphens, or root")

  return as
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

/**
 * Lifts `--as NAME` or `--as=NAME` from `args`: anywhere but the program after `-e`, and after the program only as the last
 * word, where nothing can be the program's own. Refuses it given twice.
 */
export function liftAs(args: string[]): string | undefined {
  const isAs = (arg: string) => arg === "--as" || arg.startsWith("--as=")
  const program = () => (args.includes("-e") ? args.indexOf("-e") + 1 : -1)
  const at = args.findIndex((arg, i) => i !== program() && isAs(arg))

  if (at < 0) return undefined

  const inline = args[at] !== "--as"
  const width = inline ? 1 : 2
  const value = inline ? args[at]!.slice("--as=".length) : args[at + 1]

  if (program() >= 0 && at > program() && at + width !== args.length) throw new SyntaxError("--as goes before -e: baba --as NAME -e - <<'EOF'")
  if (!value) throw new SyntaxError("--as requires NAME")
  args.splice(at, width)
  if (args.some((arg, i) => i !== program() && isAs(arg))) throw new SyntaxError("--as is given twice: pass it once, with the name that runs the command")

  return value
}

/** Lifts `--session ID` from anywhere before `-e`, and `--as NAME`: the session the command acts on, and who runs it there. */
export function sessionArgs(args: string[]): { session: string; as?: string } {
  const evalAt = args.indexOf("-e")
  const at = args.indexOf("--session")
  const explicit = at < 0 || (evalAt >= 0 && at > evalAt) ? undefined : args.splice(at, 2)[1]

  if (at >= 0 && (evalAt < 0 || at < evalAt) && !explicit) throw new SyntaxError("--session requires ID")

  const as = liftAs(args)
  const session = resolveSessionId(explicit)

  if (!session) throw new SyntaxError("run this from an agent's shell or pass --session ID")

  return { session, as }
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

export const BABA_GUIDE = `baba — live, stateful UI surfaces for Agent Skills

Surfaces & skills:
  baba open <name-or-path> [--session ID]        open a discovered skill surface by name, or any surface/skill directory by path
  baba join <session-name> <member-name>         take your place in another agent's session: from then on every baba command here acts on its surfaces
  baba new NAME [--global] [--from SPEC]         scaffold a skill with a live surface in .agents/skills/NAME (or ~/.agents/skills/NAME)
  baba skill [--project] [--claude]              install the bundled tribe skill into ~/.agents/skills/tribe (or project .agents/skills/tribe)
  baba add <name-or-repo> [--global] [--no-install] [--from DIR]
                                                 install a skill surface (e.g. canvas, files, owner/repo, owner/repo/path)
  baba start [--session ID]                      start the session shell (uses harness session or --session by-hand)
  baba service [remove]                          keep the page's address up from login on, as a user service (systemd, launchd)

Session board:
  baba /                                         read the session board (open tabs, surfaces, generations, recent person diffs)
  baba PATH                                      read a tab or sub-route view (e.g. baba /canvas, baba /canvas/boards/arch)
  baba [--gen N] PATH HANDLE name=value…         call an action (optional --gen N refuses if stale; unlocked calls prepend recent diffs;
                                                 text=@- reads stdin, text=@./file.md reads a file)
  baba wait [SECONDS]                            wait for the person or a background surface event, then print what changed
  baba restart                                   restart the session runtime to run changed code
  baba sleep                                     put the session runtime to sleep (state kept; next call wakes it)
  baba follow INSTANCE [SECONDS]                 wait until a draining instance finishes restarting
  baba [PATH] -e - <<'EOF'                       run a JS/TS program from stdin (or -e CODE for a one-liner)
  baba --session ID ...                          target an explicit session ID (works in any flag position)
  baba --as NAME ...                             in a conversation shared by members, say who runs the command (root: --as root)
  baba --version | -v                            print the babavoss version
  baba --help | -h | help                        print this guide

Programs (-e):
  In a program: await read(path) returns a view as data with offered actions as { handle, args, inputs };
  await call(path, handle, { name: value }) returns what changed and throws on refusal; print(...) writes output.
  A refusal ends the program unless it catches it; the calls before it stay done.
  root.read(path), root.call(path, handle, args), root.wait(seconds), and root.page remain available.`

export async function bv(argv: string[], selected?: string, command = "baba"): Promise<number> {
  try {
    const args = [...argv]

    if (args[0] === "help" || args[0] === "--help" || args[0] === "-h") {
      console.log(BABA_GUIDE)

      return 0
    }

    const { session, as } = sessionArgs(args)
    const member = memberIn(session, process.env, as)
    const file = registryFile(session)
    const roots = load<Record<string, OpenRoot>>(file) ?? {}
    const names = Object.keys(roots)

    // Cold-start auto-open: when invoked in an unregistered session, wake the shell root directly.
    if ((!names.length || (selected && !roots[selected])) && process.env.BABAVOSS_AUTO_OPEN !== "1" && args[0] !== "sleep" && args[0] !== "close") {
      const explicitEntry = process.env.BABAVOSS_OPEN_ENTRY
      const entry = explicitEntry && existsSync(explicitEntry) ? explicitEntry : undefined

      if (entry) {
        const started = spawnSync(process.execPath, [entry, ...argv], {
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
        const inputs: Record<string, string> = {}
        let stdin: string | undefined

        for (const value of values) {
          const at = value.indexOf("=")

          if (at < 1) throw new SyntaxError(`call arguments are name=value, each input by its name, as text=Hello: ${JSON.stringify(value)} is not`)

          const text = value.slice(at + 1)

          inputs[value.slice(0, at)] = text === "@-" ? (stdin ??= readFileSync(0, "utf8")) : FILE_ARG.test(text) ? fileArg(text.slice(1)) : text
        }
        method = "POST"
        body = JSON.stringify({ handle, args: inputs, ...(gen !== undefined && { gen }) })
      }
    }

    const client = serviceClient(root.state, session, root.entry, process.env, {
      command,
      cwd: root.directory,
      name,
      onReplaced: () => console.log(`${name}: the runtime had stopped answering and was started again; its state is kept`),
    })
    let endpoint = await client.ready()
    // The person's address: the session's own port at the front door, which this command starts where none runs and asks
    // to hold the port; at the runtime's own port where the home has no front door, the door holds none, or the root is not
    // the session's shell, the one the door sends the person to.
    const said = name === "baba" ? namedAs(session) : undefined
    const front = !said || path === "sleep" || path === "close" ? undefined : await ensureFront(process.env.BABAVOSS_FRONT_ENTRY)
    const held = front && said ? await holdAt(front, said) : undefined
    const pageOf = (e: Endpoint) => (held ? pageAt(held.port) : said ? pageAt(e.port) : `http://127.0.0.1:${e.port}`)
    let page = pageOf(endpoint)

    if (held?.moved) console.log(`the old address http://127.0.0.1:${held.moved}/ is held by another process; old links reach it`)

    // A program names its calls, each by the same name, so the log keeps them as one move.
    const named = path === "-e" ? `${PROGRAM}${randomUUID().slice(0, 8)}` : undefined
    const request = async (url: string, reqMethod = "GET", reqBody?: string, accept = "text/plain") => {
      const response = await client.request(url, {
        method: reqMethod,
        ...(reqBody !== undefined && { body: reqBody }),
        accept,
        actor: member ? `member:${member}` : `agent:${session}`,
        ...(named && reqMethod === "POST" && { id: named }),
      })
      const current = client.endpoint()

      if (current) {
        endpoint = current
        page = pageOf(endpoint)
      }

      return response
    }
    // An open always names the page; any other answer names it only when the address is not the one last named.
    const announce = () => {
      if (path === "sleep" || path === "close") return
      if (root.page !== page) {
        console.log(`page: ${page}  a new address`)
        root.page = page
        save(file, roots)
      } else if (!path) console.log(`page: ${page}`)
    }

    /**
     * The program door: the code given runs here, in this command's process, with `read`, `call` and `print` in scope, and
     * `root` as before. It is arbitrary code with this process's file and network access, which is what the agent's own
     * shell, which runs this command, already has: the door adds no reach, and no sandbox.
     */
    if (program) {
      const given = handle === "-" ? readFileSync(0, "utf8") : handle!
      const gens = new Map<string, number>()
      const aliases = new Map<string, string>()
      const slotKey = (at: string) => {
        const seg = at.split("/").filter(Boolean)

        if (!seg.length) return "/"
        if (seg[0] === "tabs" && seg[1]) return `/tabs/${seg[1]}`

        return `/${seg[0]}`
      }
      const canonical = (at: string) => {
        const key = slotKey(at)

        return aliases.get(key) ?? key
      }
      const rememberGen = (at: string, response: Response, payload?: unknown) => {
        const all = response.headers.get(GENS_HEADER)

        if (all) {
          try {
            for (const [k, v] of Object.entries(JSON.parse(all) as Record<string, number>)) {
              if (typeof v === "number") gens.set(k, v)
            }
          } catch {}
        }
        if (payload && typeof payload === "object" && !Array.isArray(payload) && Array.isArray((payload as { tabs?: unknown }).tabs)) {
          for (const tab of (payload as { tabs: { at?: unknown; n?: unknown }[] }).tabs) {
            if (tab && typeof tab === "object" && typeof tab.at === "string" && typeof tab.n === "number") {
              aliases.set(`/tabs/${tab.n}`, tab.at)
            }
          }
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
        rememberGen(at, response, result)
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
      for (const until = Date.now() + ms; ; await sleep(100)) {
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
      console.log(`${name}: instance ${handle} ${isRunning ? "restarted" : "is gone"}; instance ${next.instance} answers`)

      return 0
    }

    const response = await request(route, method, body)

    // Restarting at once: the answer is given once the instance in its place answers.
    if (path === "restart" && response.status === 200) {
      const was = endpoint.instance!

      console.log(await response.text())

      const next = await after(was, 30_000)

      announce()
      console.log(next ? `${name}: instance ${next.instance} answers` : `${name}: instance ${was} still runs; follow it: ${command} follow ${was}`)

      return next ? 0 : 1
    }
    announce()
    // What the skill does not say: the command's name here, and its words besides a path and a handle.
    if (!path) {
      const where = /^[^\s/]+\//.test(command) ? ", from the project's directory" : ""

      console.log(`command: ${command}${where}; ${command} wait [SECONDS] waits for the person, then tells what changed`)
    }
    if (response.body) {
      const reader = response.body.getReader()

      for (;;) {
        const { done, value } = await reader.read()

        if (done) break
        process.stdout.write(value)
      }
    }
    process.stdout.write("\n")

    return response.ok ? 0 : response.status === 400 ? 2 : 1
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))

    return error instanceof SyntaxError ? 2 : 1
  }
}
