// What a client needs of the front door: the port a home's asks for, which is none for a home that is not the person's,
// the address a session's page has, which version takes another's place, and a door's paths below its mount.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { unmounted } from "../../framework/core/runtime/door.ts"
import { FRONT_PORT, ensureFront, findFront, frontFile, frontPort, older, pageAt } from "../../framework/core/runtime/front.ts"

const made: string[] = []
const temporary = () => {
  const dir = mkdtempSync(join(tmpdir(), "baba-front-"))

  made.push(dir)

  return dir
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it("asks for 8677 in the person's own home, the port its settings name, or the one BABAVOSS_PORT names", () => {
  const settings = join(temporary(), "settings.json")
  const own = { BABAVOSS_HOME: join(homedir(), ".baba"), BABAVOSS_SETTINGS: settings }

  expect(FRONT_PORT).toBe(8677)
  expect(frontPort(own)).toBe(8677)
  expect(frontPort({ BABAVOSS_SETTINGS: settings })).toBe(8677)
  writeFileSync(settings, JSON.stringify({ port: 9100 }))
  expect(frontPort(own)).toBe(9100)
  writeFileSync(settings, JSON.stringify({ port: "not a port" }))
  expect(frontPort(own)).toBe(8677)
  expect(frontPort({ ...own, BABAVOSS_PORT: "9200" })).toBe(9200)
  expect(frontPort({ ...own, BABAVOSS_PORT: "0" })).toBe(0)
})

it("gives a home that is not the person's no front door, unless its port is named, and none where it says none", () => {
  const home = temporary()

  expect(frontPort({ BABAVOSS_HOME: home })).toBeUndefined()
  expect(frontPort({ BABAVOSS_HOME: home, BABAVOSS_PORT: "0" })).toBe(0)
  expect(frontPort({ BABAVOSS_HOME: join(homedir(), ".baba"), BABAVOSS_PORT: "none" })).toBeUndefined()
})

it("starts no front door where the home has none or no entry is given, and finds none that is not running", async () => {
  const home = temporary()

  expect(await ensureFront("/no/such/entry.ts", { BABAVOSS_HOME: home })).toBeUndefined()
  expect(await ensureFront(undefined, { BABAVOSS_HOME: home, BABAVOSS_PORT: "0" })).toBeUndefined()
  expect(findFront({ BABAVOSS_HOME: home })).toBeUndefined()
  // A file left by a front door whose process is gone names none.
  writeFileSync(frontFile({ BABAVOSS_HOME: home }), JSON.stringify({ port: 9, pid: 2 ** 22 + 1, version: "0.0.0", token: "t" }))
  expect(findFront({ BABAVOSS_HOME: home })).toBeUndefined()
  writeFileSync(frontFile({ BABAVOSS_HOME: home }), JSON.stringify({ port: 9, pid: process.pid, version: "0.0.0", token: "t" }))
  expect(findFront({ BABAVOSS_HOME: home })).toMatchObject({ port: 9, pid: process.pid })
})

it("puts a session's page at its name, at the front door where one runs and at its runtime's port where none does", () => {
  expect(pageAt("katla-frostveil", 40123, { port: 8677 })).toBe("http://127.0.0.1:8677/katla-frostveil/")
  expect(pageAt("katla-frostveil", 40123)).toBe("http://127.0.0.1:40123/katla-frostveil/")
})

it("takes a front door's place only where it is older", () => {
  expect(older("0.89.0", "0.90.0")).toBe(true)
  expect(older("0.9.0", "0.10.0")).toBe(true)
  expect(older("0.90.0", "0.90.0")).toBe(false)
  expect(older("1.0.0", "0.90.0")).toBe(false)
})

it("reads a door's paths below its mount, and leaves every other path as it is", () => {
  expect(unmounted("/katla-frostveil", "/katla-frostveil")).toBe("/")
  expect(unmounted("/katla-frostveil/", "/katla-frostveil")).toBe("/")
  expect(unmounted("/katla-frostveil/canvas/items/3", "/katla-frostveil")).toBe("/canvas/items/3")
  expect(unmounted("/katla-frostveil?open", "/katla-frostveil")).toBe("/?open")
  expect(unmounted("/katla-frostveil/_s/canvas/_/app.js", "/katla-frostveil")).toBe("/_s/canvas/_/app.js")
  expect(unmounted("/katla-frostveilled/x", "/katla-frostveil")).toBe("/katla-frostveilled/x")
  expect(unmounted("/canvas", "/katla-frostveil")).toBe("/canvas")
  expect(unmounted("/canvas", undefined)).toBe("/canvas")
})
