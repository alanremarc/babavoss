// The ports sessions are reached at. The front door gives each session a port of its own, kept for its life and never
// given to another, so its address is one origin the whole time. `ports/PORT` holds the session's id, made with `wx` so
// two sessions never take one port, and is never removed; `sessions/ID/port` holds the port the session is at now. A port
// is kept only once the door holds it. The person's own home draws ports from its range at random; another home keeps what
// the system gives, so it never takes one of theirs.
import { randomUUID } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { baseDir, sanitizeSession, type Env } from "./state.ts"

/** The ports a session is given: above the front door's own default, below where a runtime's `listen(0)` takes its own. */
export const FIRST_PORT = 8678
export const LAST_PORT = 32767

const home = (env: Env) => baseDir({ name: "" }, env)
const portsDir = (env: Env) => join(home(env), "ports")
const portFile = (id: string, env: Env) => join(home(env), "sessions", sanitizeSession(id), "port")
const text = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8").trim() || undefined
  } catch {
    return undefined
  }
}

/** The port the session is at; undefined before it was given one. */
export function portOf(id: string, env: Env = process.env): number | undefined {
  const port = Number(text(portFile(id, env)))

  return Number.isInteger(port) && port > 0 && port < 65536 && text(join(portsDir(env), String(port))) === sanitizeSession(id) ? port : undefined
}

/** Keeps `port` as the session's where no session was ever given it; false where one was, so it is not given twice. */
function give(session: string, port: number, env: Env): boolean {
  mkdirSync(portsDir(env), { recursive: true, mode: 0o700 })
  mkdirSync(join(home(env), "sessions", session), { recursive: true, mode: 0o700 })
  try {
    writeFileSync(join(portsDir(env), String(port)), session, { flag: "wx", mode: 0o600 })
  } catch (error) {
    // Given to another session before, or by a claim at the same time.
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
    throw error
  }

  const file = portFile(session, env)
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`

  writeFileSync(tmp, String(port), { mode: 0o600 })
  renameSync(tmp, file)

  return true
}

/** Keeps a port the door bound as the session's, where no session of this home was given it before. */
export function keepPort(id: string, port: number, env: Env = process.env): boolean {
  return give(sanitizeSession(id), port, env)
}

/**
 * A port of the range that no session of this home was ever given and `usable` does not refuse, drawn at random, so the
 * next session's port cannot be told in advance and the given ones do not creep up through other tools' ports in order;
 * undefined where the range has none left. It is not kept: the door binds it first, then keeps it with `keepPort`, so a
 * port that would not bind is never spent.
 */
export function drawPort(usable: (port: number) => boolean = () => true, env: Env = process.env, random: () => number = Math.random): number | undefined {
  let given: Set<number>

  try {
    given = new Set(readdirSync(portsDir(env)).map(Number))
  } catch {
    given = new Set()
  }

  const free: number[] = []

  for (let port = FIRST_PORT; port <= LAST_PORT; port++) if (!given.has(port) && usable(port)) free.push(port)

  return free.length ? free[Math.floor(random() * free.length)] : undefined
}
