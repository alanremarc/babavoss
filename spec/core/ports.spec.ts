// The ports sessions are reached at: each session given one of its own and kept, two never given one, and none given twice.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { FIRST_PORT, LAST_PORT, drawPort, keepPort, portOf } from "../../framework/runtime/state/ports.ts"

const homes: string[] = []
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), "baba-ports-"))

  homes.push(dir)

  return { BABAVOSS_HOME: dir }
}

afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("gives a session no port before one is kept, then keeps the one the door bound as the session's", () => {
  const env = home()
  const port = drawPort(undefined, env)!

  expect(portOf("sess-1", env)).toBeUndefined()
  expect(port).toBeGreaterThanOrEqual(FIRST_PORT)
  expect(port).toBeLessThanOrEqual(LAST_PORT)
  expect(portOf("sess-1", env)).toBeUndefined()
  expect(keepPort("sess-1", port, env)).toBe(true)
  expect(portOf("sess-1", env)).toBe(port)
  expect(readFileSync(join(env.BABAVOSS_HOME, "ports", String(port)), "utf8")).toBe("sess-1")
})

it("draws at random over the range, so the next port is not the one after the highest given", () => {
  const env = home()
  const drawn = new Set(Array.from({ length: 40 }, () => drawPort(undefined, env)))

  expect(drawn.size).toBeGreaterThan(30)
  expect(drawPort(undefined, env, () => 0)).toBe(FIRST_PORT)
  expect(drawPort(undefined, env, () => 0.999999)).toBe(LAST_PORT)
  expect(keepPort("sess-a", FIRST_PORT, env)).toBe(true)
  expect(drawPort(undefined, env, () => 0)).toBe(FIRST_PORT + 1)
})

it("never draws a port given before, the one a session left among them, nor one it is told is not usable", () => {
  const env = home()

  expect(keepPort("sess-1", FIRST_PORT, env)).toBe(true)
  expect(keepPort("sess-1", FIRST_PORT + 1, env)).toBe(true)
  expect(portOf("sess-1", env)).toBe(FIRST_PORT + 1)
  expect(keepPort("sess-2", FIRST_PORT, env)).toBe(false)
  expect(drawPort((port) => port !== FIRST_PORT + 2, env, () => 0)).toBe(FIRST_PORT + 3)
  expect(readFileSync(join(env.BABAVOSS_HOME, "ports", String(FIRST_PORT)), "utf8")).toBe("sess-1")
})

it("spends no port it only drew: one that would not bind is drawn again", () => {
  const env = home()
  const port = drawPort(undefined, env, () => 0)

  expect(drawPort(undefined, env, () => 0)).toBe(port)
})

it("takes no port whose file names another session as the session's own", () => {
  const env = home()

  expect(keepPort("sess-1", FIRST_PORT, env)).toBe(true)
  mkdirSync(join(env.BABAVOSS_HOME, "sessions", "sess-2"), { recursive: true })
  writeFileSync(join(env.BABAVOSS_HOME, "sessions", "sess-2", "port"), String(FIRST_PORT))
  expect(portOf("sess-2", env)).toBeUndefined()
})

it("keeps a port the system gave as the session's, and never keeps one this home gave before", () => {
  const env = home()

  expect(keepPort("sess-1", 41000, env)).toBe(true)
  expect(portOf("sess-1", env)).toBe(41000)
  expect(keepPort("sess-2", 41000, env)).toBe(false)
  expect(portOf("sess-2", env)).toBeUndefined()
})

it("draws nothing once every port of the range was given or refused", () => {
  const env = home()

  mkdirSync(join(env.BABAVOSS_HOME, "ports"), { recursive: true })
  writeFileSync(join(env.BABAVOSS_HOME, "ports", String(LAST_PORT)), "sess-0")
  expect(drawPort((port) => port === LAST_PORT, env)).toBeUndefined()
})
