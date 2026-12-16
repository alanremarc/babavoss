// The names sessions go by: each given one at its first open, unique on the machine and kept, and found again by name.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { offeredName, saidName } from "../../../core/session.ts"
import { SESSION_NAME, namedAs, sessionName, sessionOfName, sessions } from "../../../host/runtime/state/names.ts"

const homes: string[] = []
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), "baba-names-"))

  homes.push(dir)

  return { BABAVOSS_HOME: dir }
}

afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("offers a session Northern names, the first always the same, and says a name as it is called", () => {
  expect(offeredName("sess-1")).toBe(offeredName("sess-1"))
  expect(offeredName("sess-1")).not.toBe(offeredName("9f8e7d6c-0000-4000-8000-111111111111"))
  expect(saidName(offeredName("sess-1"))).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/)
  expect(offeredName("sess-1")).toMatch(SESSION_NAME)
  expect(offeredName("sess-1", 1)).toMatch(SESSION_NAME)
  expect(offeredName("sess-1", 1)).not.toBe(offeredName("sess-1"))
  expect(offeredName("sess-1", 1)).toBe(offeredName("sess-1", 1))
  expect(saidName("katla-frostveil")).toBe("Katla Frostveil")
})

it("gives a session its first offered name once, keeps it, and finds the session by name", () => {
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
