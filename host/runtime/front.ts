// What a client needs of the front door (host/shell/src/front.ts): the one resident process a machine through which the person
// reaches every session, at a port of each session's own. Here: the port it lists the sessions at, the file it names
// itself in, how a command finds it or starts it where none runs, how it asks for a session's port, and a page's address.
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync } from "node:fs"
import { homedir, userInfo } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { settingsAt } from "./provision.ts"
import { FRONT_ROUTE } from "../../core/session.ts"
import { VERSION } from "./update.ts"
import { alive, apart, processes, SOON_MS } from "./service.ts"

export { FRONT_ROUTE }

/** The port the front door asks for where nothing says another. */
export const FRONT_PORT = 8677
/** The request header that proves a command to the front door: its token, as its file gives it. */
export const FRONT_HEADER = "babavoss-front"
/** How a front door ends when a newer one is to take its place: a failure, so a service manager starts it again. */
export const REPLACED_EXIT = 75
export const FRONT_STARTUP_MS = 8000

/** `managed`: a service manager keeps it up, and starts it again where it ends. */
export type Front = { port: number; pid: number; version: string; token: string; managed?: boolean }

type Env = Readonly<Record<string, string | undefined>>

const own = (env: Env) => join(env.HOME ?? homedir(), ".baba")
const home = (env: Env) => env.BABAVOSS_HOME ?? own(env)

let account: string | undefined

/** The home /etc/passwd gives the user `uid`, where it lists them; undefined where it does not, as a directory service's user. */
export const passwdHome = (uid: number | undefined, passwd: string): string | undefined => {
  if (uid === undefined) return undefined

  const dir = passwd
    .split("\n")
    .map((line) => line.split(":"))
    .find((fields) => fields.length >= 7 && fields[2] === String(uid))?.[5]

  return dir?.startsWith("/") ? resolve(dir) : undefined
}

/**
 * The home the system's account record gives the user who runs this, which a trial cannot move by setting $HOME: Bun's
 * `os.userInfo().homedir` reads $HOME, so the record is read: /etc/passwd where it lists the user, else the shell is asked
 * for `~USER`, which reads the record wherever it is kept. Asked once.
 */
export function accountHome(): string {
  if (account !== undefined) return account
  try {
    const listed = passwdHome(process.getuid?.(), readFileSync("/etc/passwd", "utf8"))

    if (listed) return (account = listed)
  } catch {}
  try {
    const said = processes().spawnSync("sh", ["-c", 'eval "printf %s ~$(id -un)"'], { encoding: "utf8", env: { PATH: process.env.PATH ?? "/usr/bin:/bin" }, timeout: 2000 }).stdout

    account = said?.startsWith("/") ? resolve(said) : userInfo().homedir
  } catch {
    account = userInfo().homedir
  }

  return account
}

/** The path with its links followed, so two spellings of one folder are one; what does not exist yet is kept as named under its real parent. */
function real(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    const parent = dirname(path)

    return parent === path ? path : join(real(parent), basename(path))
  }
}

/**
 * Whether this home is the person's own, `~/.baba`, which alone has a front door where nothing names its port and gives
 * its sessions ports from the range: `~` as $HOME says it and as the account record says it, both with links followed,
 * so a trial that sets $HOME and BABAVOSS_HOME to a home of its own is never the person's, and a linked home still is.
 */
export const personsHome = (env: Env = process.env) => {
  const at = real(own(env))

  return real(home(env)) === at && at === real(join(accountHome(), ".baba"))
}

export const frontFile = (env: Env = process.env) => join(home(env), "front.json")
export const frontLog = (env: Env = process.env) => join(home(env), "front.log")

const portOf = (value: unknown): number | undefined => {
  const port = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value

  return typeof port === "number" && Number.isInteger(port) && port >= 0 && port < 65536 ? port : undefined
}

/**
 * The port the front door of this home asks for; undefined where the home has none. BABAVOSS_PORT names it, 0 for any
 * free one, or says `none`. Else the person's own home takes `port` of its settings.json, or 8677; another home, as a
 * trial's, has no front door, so it never takes the person's address.
 */
export function frontPort(env: Env = process.env): number | undefined {
  const named = portOf(env.BABAVOSS_PORT)

  if (named !== undefined) return named
  if (env.BABAVOSS_PORT === "none" || !personsHome(env)) return undefined
  try {
    return portOf((JSON.parse(readFileSync(env.BABAVOSS_SETTINGS || settingsAt(), "utf8")) as { port?: unknown }).port) || FRONT_PORT
  } catch {
    return FRONT_PORT
  }
}

/** The front door that runs for this home, as it named itself; undefined where none does. */
export function findFront(env: Env = process.env): Front | undefined {
  try {
    const front = JSON.parse(readFileSync(frontFile(env), "utf8")) as Front

    return Number.isInteger(front.port) && front.port > 0 && typeof front.token === "string" && alive(front.pid) ? front : undefined
  } catch {
    return undefined
  }
}

/** Whether version `a` is older than `b`, by their numbers. */
export const older = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => Number(n) || 0))

  for (let i = 0; i < 3; i++) if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) < (y![i] ?? 0)

  return false
}

/** Starts the front door's entry apart from its waker, as a runtime is woken (service.ts), logging to the home. */
export function wakeFront(entry: string, env: NodeJS.ProcessEnv = process.env): void {
  mkdirSync(home(env), { recursive: true, mode: 0o700 })

  const log = openSync(frontLog(env), "a", 0o600)

  try {
    processes().spawn(...apart(process.execPath, [entry], env), { detached: true, stdio: ["ignore", "ignore", log], env, cwd: home(env) }).unref()
  } finally {
    closeSync(log)
  }
}

/**
 * The front door of this home, started with `entry` where none runs, and where the one that runs is older than this
 * code: that one is asked to leave, and its service manager or this command starts the one in its place. Undefined where
 * the home has no front door, or none came up in `waitMs`: the session's page is then at its runtime's own port.
 */
export async function ensureFront(entry: string | undefined, env: NodeJS.ProcessEnv = process.env, waitMs = FRONT_STARTUP_MS): Promise<Front | undefined> {
  if (!entry || frontPort(env) === undefined) return undefined

  const found = findFront(env)

  if (found && !older(found.version, VERSION)) return found
  try {
    if (found) {
      await fetch(`http://127.0.0.1:${found.port}${FRONT_ROUTE}/stop`, {
        method: "POST",
        headers: { [FRONT_HEADER]: found.token },
        signal: AbortSignal.timeout(1000),
      }).catch(() => {})
    }
    if (!found?.managed) wakeFront(entry, env)
  } catch {
    return found
  }
  // Looked at often while a door is due, and less often after, as a runtime is waited for (service.ts).
  for (const since = Date.now(), until = since + waitMs; Date.now() < until; await Bun.sleep(Date.now() - since < SOON_MS ? 5 : 50)) {
    const next = findFront(env)

    if (next && next.pid !== found?.pid) return next
    // A managed one that never came back: this command starts one, so the person has an address.
    if (found?.managed && !next && Date.now() > until - waitMs / 2) {
      wakeFront(entry, env)
      found.managed = false
    }
  }

  return findFront(env)
}

/** What the front door answers when it holds a session's port: the port, and `moved`, the one it was at, where another process held that. */
export type Held = { port: number; moved?: number }

/**
 * Asks the front door to hold the port of the session named `name`, given now where it has none; undefined where the door
 * answers nothing that says one, as an older door does: the session's page is then at its runtime's own port.
 */
export async function holdAt(front: Pick<Front, "port" | "token">, name: string): Promise<Held | undefined> {
  try {
    const answer = await fetch(`http://127.0.0.1:${front.port}${FRONT_ROUTE}/hold`, {
      method: "POST",
      headers: { [FRONT_HEADER]: front.token, "content-type": "application/json" },
      body: JSON.stringify({ name }),
      signal: AbortSignal.timeout(5000),
    })
    const held = answer.ok ? ((await answer.json()) as Partial<Held>) : undefined

    return held && Number.isInteger(held.port) ? { port: held.port!, ...(Number.isInteger(held.moved) && { moved: held.moved }) } : undefined
  } catch {
    return undefined
  }
}

/** The address of a page at `port`: a session's own port at the front door, or its runtime's where the door holds none. */
export const pageAt = (port: number): string => `http://127.0.0.1:${port}/`
