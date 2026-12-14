// What a client needs of the front door: the port a home's asks for, which is none for a home that is not the person's,
// the address a session's page has, and which version takes another's place.
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it } from "bun:test"
import { FRONT_PORT, accountHome, ensureFront, findFront, frontFile, frontPort, older, pageAt, personsHome } from "../../framework/core/runtime/front.ts"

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

it("reads the person's own home from the account record, so a trial that sets HOME and BABAVOSS_HOME to its own is not it", () => {
  const trial = temporary()

  expect(personsHome({ HOME: accountHome(), BABAVOSS_HOME: join(accountHome(), ".baba") })).toBe(true)
  expect(personsHome({ HOME: trial, BABAVOSS_HOME: join(trial, ".baba") })).toBe(false)
  expect(personsHome({ HOME: trial })).toBe(false)
  expect(frontPort({ HOME: trial, BABAVOSS_HOME: join(trial, ".baba") })).toBeUndefined()
  expect(frontPort({ HOME: trial, BABAVOSS_HOME: join(trial, ".baba"), BABAVOSS_PORT: "9555" })).toBe(9555)
})

it("finds the person's own home where $HOME spells it through a link (k36)", () => {
  const linked = join(temporary(), "home")

  symlinkSync(accountHome(), linked)
  expect(personsHome({ HOME: linked })).toBe(true)
  expect(personsHome({ HOME: accountHome(), BABAVOSS_HOME: join(linked, ".baba") })).toBe(true)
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

it("puts a page at the root of its port, the session's own at the front door or its runtime's", () => {
  expect(pageAt(8678)).toBe("http://127.0.0.1:8678/")
})

it("takes a front door's place only where it is older", () => {
  expect(older("0.89.0", "0.90.0")).toBe(true)
  expect(older("0.9.0", "0.10.0")).toBe(true)
  expect(older("0.90.0", "0.90.0")).toBe(false)
  expect(older("1.0.0", "0.90.0")).toBe(false)
})
