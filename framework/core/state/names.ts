// The names sessions go by. A session is given one readable name at its first open, unique on this machine and kept for
// its life: it is the session's address at the front door and what the agent and the page say. `names/NAME` holds the
// session's id, made with `wx` so two sessions never take one name; `sessions/ID/name` holds the name.
import { randomUUID } from "node:crypto"
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { offeredName } from "../session.ts"
import { baseDir, sanitizeSession, type Env } from "./state.ts"

/** What a session's name is made of: lowercase words joined by hyphens, as it stands in an address. */
export const SESSION_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** How many Northern names a session is offered before its own id is added to the first. */
const OFFERS = 64

const home = (env: Env) => baseDir({ name: "" }, env)
const namesDir = (env: Env) => join(home(env), "names")
const sessionsDir = (env: Env) => join(home(env), "sessions")
const nameFile = (id: string, env: Env) => join(sessionsDir(env), sanitizeSession(id), "name")
const text = (file: string): string | undefined => {
  try {
    return readFileSync(file, "utf8").trim() || undefined
  } catch {
    return undefined
  }
}

/** The session a name is the name of; undefined where no session has it. */
export function sessionOfName(name: string, env: Env = process.env): string | undefined {
  return SESSION_NAME.test(name) ? text(join(namesDir(env), name)) : undefined
}

/** The name a session has; undefined before it was given one. */
export const namedAs = (id: string, env: Env = process.env): string | undefined => text(nameFile(id, env))

/** The session's name: the one it has, or the first free one it is offered, taken now and kept. */
export function sessionName(id: string, env: Env = process.env): string {
  const session = sanitizeSession(id)
  const has = namedAs(session, env)

  if (has && sessionOfName(has, env) === session) return has

  mkdirSync(namesDir(env), { recursive: true, mode: 0o700 })
  mkdirSync(join(sessionsDir(env), session), { recursive: true, mode: 0o700 })

  for (let attempt = 0; ; attempt++) {
    const name = attempt < OFFERS ? offeredName(session, attempt) : `${offeredName(session)}-${attempt - OFFERS + 2}`
    const file = join(namesDir(env), name)

    try {
      writeFileSync(file, session, { flag: "wx", mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
      // Its own from an earlier try that did not finish, or another session's.
      if (text(file) !== session) continue
    }
    writeFileSync(nameFile(session, env), name, { mode: 0o600 })

    return name
  }
}

/** Every session this machine keeps, with its name: one that has none yet is given one. */
export function sessions(env: Env = process.env): { id: string; name: string }[] {
  let ids: string[]

  try {
    ids = readdirSync(sessionsDir(env)).filter((id) => statSync(join(sessionsDir(env), id), { throwIfNoEntry: false })?.isDirectory())
  } catch {
    return []
  }

  return ids.map((id) => ({ id, name: sessionName(id, env) }))
}

/** Where a conversation joined another's session: that session's id, and the member's name there. */
export type Joined = { session: string; member: string }

const joinedFile = (id: string, env: Env) => join(sessionsDir(env), sanitizeSession(id), "joined")

/** The session a conversation joined, and its name there; undefined where it joined none. */
export function joinedOf(id: string, env: Env = process.env): Joined | undefined {
  try {
    const kept = JSON.parse(readFileSync(joinedFile(id, env), "utf8")) as Partial<Joined>

    return typeof kept.session === "string" && typeof kept.member === "string" ? { session: kept.session, member: kept.member } : undefined
  } catch {
    return undefined
  }
}

/**
 * Joins conversation `id` to the session named `name`, as `member`; refuses a name no session has. Joining its own session
 * shares the conversation among members that each pass `--as`: `joined` then names the conversation's own session, which
 * no other path writes, and its `member` is only who joined last. A shared conversation joins no other session. Joining
 * its own as root ends sharing and removes `joined` ("ended"); where nothing was shared it changes nothing ("unshared"),
 * and a conversation joined to another session is refused and keeps its join, as root or as a member.
 */
export function joinSession(id: string, name: string, member: string, env: Env = process.env): Joined | "ended" | "unshared" {
  const session = sessionOfName(name, env)
  const own = sanitizeSession(id)
  const file = joinedFile(id, env)

  if (!session) throw new Error(`no session is named ${name}: its agent's \`baba open\` prints the name`)

  const was = joinedOf(id, env)
  const shared = was?.session === own

  if (shared && session !== own) throw new Error("this conversation is shared by its members: it joins no other session while they work")
  if (was && !shared && session === own && member !== "root") {
    const there = namedAs(was.session, env) ?? was.session

    throw new Error(`this conversation joined ${there} as ${was.member}: it shares its own session with no members while it works there; its join is kept`)
  }
  if (session === own && member === "root") {
    if (was && !shared) {
      const there = namedAs(was.session, env) ?? was.session

      throw new Error(`this conversation joined ${there} as ${was.member} and shares nothing: joining its own as root changes nothing; its join is kept`)
    }
    if (!shared) return "unshared"
    rmSync(file, { force: true })

    return "ended"
  }
  if (!SESSION_NAME.test(member) || member === "root") {
    throw new Error("a member's name is lowercase words joined by hyphens, such as start-builder, and not root")
  }

  const joined = { session, member }
  // A name of this write's own, so that two joins at once never write one file: a read never sees it half written.
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`

  mkdirSync(join(sessionsDir(env), own), { recursive: true, mode: 0o700 })
  writeFileSync(tmp, JSON.stringify(joined), { mode: 0o600 })
  renameSync(tmp, file)

  return joined
}
