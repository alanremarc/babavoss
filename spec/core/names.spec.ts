// The names sessions go by: each given one at its first open, unique on the machine and kept, and found again by it.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { agentNameOf, offeredName, saidName } from "../../framework/core/session.ts"
import { SESSION_NAME, joinSession, joinedOf, namedAs, sessionName, sessionOfName, sessions } from "../../framework/runtime/state/names.ts"

const homes: string[] = []
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), "baba-names-"))

  homes.push(dir)

  return { BABAVOSS_HOME: dir }
}

afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("offers a session Northern names, the first the one it was always called, and says a name as it is called", () => {
  expect(saidName(offeredName("sess-1"))).toBe(agentNameOf("sess-1"))
  expect(offeredName("sess-1")).toMatch(SESSION_NAME)
  expect(offeredName("sess-1", 1)).toMatch(SESSION_NAME)
  expect(offeredName("sess-1", 1)).not.toBe(offeredName("sess-1"))
  expect(offeredName("sess-1", 1)).toBe(offeredName("sess-1", 1))
  expect(saidName("katla-frostveil")).toBe("Katla Frostveil")
})

it("gives a session its first offered name once, keeps it, and finds the session by it", () => {
  const env = home()
  const name = sessionName("sess-1", env)

  expect(name).toBe(offeredName("sess-1"))
  expect(sessionName("sess-1", env)).toBe(name)
  expect(namedAs("sess-1", env)).toBe(name)
  expect(sessionOfName(name, env)).toBe("sess-1")
  expect(readFileSync(join(env.BABAVOSS_HOME, "names", name), "utf8")).toBe("sess-1")
  expect(sessionOfName("no-such", env)).toBeUndefined()
  expect(sessionOfName("../sessions", env)).toBeUndefined()
})

it("gives the next free name where another session has the first, so no two share one", () => {
  const env = home()

  mkdirSync(join(env.BABAVOSS_HOME, "names"), { recursive: true })
  writeFileSync(join(env.BABAVOSS_HOME, "names", offeredName("sess-2")), "another")

  const name = sessionName("sess-2", env)

  expect(name).toBe(offeredName("sess-2", 1))
  expect(sessionOfName(name, env)).toBe("sess-2")
  expect(sessionOfName(offeredName("sess-2"), env)).toBe("another")
})

it("takes a name it had claimed and not yet kept, as after a start that did not finish", () => {
  const env = home()

  mkdirSync(join(env.BABAVOSS_HOME, "names"), { recursive: true })
  writeFileSync(join(env.BABAVOSS_HOME, "names", offeredName("sess-3")), "sess-3")
  expect(sessionName("sess-3", env)).toBe(offeredName("sess-3"))
})

it("lists every session the home keeps, naming one that has no name yet", () => {
  const env = home()

  expect(sessions(env)).toEqual([])
  sessionName("sess-a", env)
  mkdirSync(join(env.BABAVOSS_HOME, "sessions", "sess-b"), { recursive: true })
  expect(sessions(env).sort((a, b) => a.id.localeCompare(b.id))).toEqual([
    { id: "sess-a", name: offeredName("sess-a") },
    { id: "sess-b", name: offeredName("sess-b") },
  ])
})

it("shares a conversation that joins its own session, keeps it from joining another, and ends sharing when it joins as root", () => {
  const env = home()
  const own = sessionName("sess-root", env)
  const other = sessionName("sess-other", env)

  expect(joinSession("sess-root", own, "alpha", env)).toEqual({ session: "sess-root", member: "alpha" })
  expect(joinedOf("sess-root", env)).toEqual({ session: "sess-root", member: "alpha" })
  expect(joinSession("sess-root", own, "beta", env)).toEqual({ session: "sess-root", member: "beta" })
  expect(() => joinSession("sess-root", other, "alpha", env)).toThrow("this conversation is shared by its members")
  expect(joinedOf("sess-root", env)?.session).toBe("sess-root")
  expect(joinSession("sess-root", own, "root", env)).toBe("ended")
  expect(joinedOf("sess-root", env)).toBeUndefined()
  expect(existsSync(join(env.BABAVOSS_HOME, "sessions", "sess-root", "joined"))).toBe(false)
  expect(joinSession("sess-root", other, "alpha", env)).toEqual({ session: "sess-other", member: "alpha" })
})

it("joining its own session as root changes nothing where nothing is shared, and keeps a join to another session", () => {
  const env = home()
  const own = sessionName("sess-root", env)
  const other = sessionName("sess-other", env)

  expect(joinSession("sess-root", own, "root", env)).toBe("unshared")
  expect(joinedOf("sess-root", env)).toBeUndefined()
  joinSession("sess-root", other, "alpha", env)
  expect(() => joinSession("sess-root", own, "root", env)).toThrow(`this conversation joined ${other} as alpha and shares nothing`)
  expect(joinedOf("sess-root", env)).toEqual({ session: "sess-other", member: "alpha" })
})

it("refuses to share a conversation joined to another session, and keeps its join", () => {
  const env = home()
  const own = sessionName("sess-root", env)
  const other = sessionName("sess-other", env)

  joinSession("sess-root", other, "alpha", env)
  expect(() => joinSession("sess-root", own, "beta", env)).toThrow(`this conversation joined ${other} as alpha: it shares its own session with no members`)
  expect(joinedOf("sess-root", env)).toEqual({ session: "sess-other", member: "alpha" })
})
