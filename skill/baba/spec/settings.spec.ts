// Stories of the person's settings at /settings: the agent reads them all and sets one as the person can; the person sets
// one and the agent sees it; a change to the file underneath shows; what the file holds that the settings do not know
// survives a write. Each file is the spec's own, never the person's.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { DEFAULTS, story, writeSettings } from "babavoss/core"
import baba from "../src/baba.ts"
import { settingsWith } from "../src/settings.ts"

const isWatchSettings = (c: { kind: string }) => c.kind === "watch-settings"
const isWrite = (c: { kind: string }) => c.kind === "write-settings"

const poll = async (ok: () => boolean, timeout = 3000) => {
  const until = Date.now() + timeout

  while (!ok()) {
    if (Date.now() > until) throw new Error("timed out")
    await new Promise((done) => setTimeout(done, 10))
  }
}

const kept = { env: process.env.BABAVOSS_SETTINGS, project: process.env.BABAVOSS_PROJECT_DIR }
let file = ""

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "baba-settings-"))

  file = join(dir, "settings.json")
  process.env.BABAVOSS_SETTINGS = file
  process.env.BABAVOSS_PROJECT_DIR = mkdtempSync(join(tmpdir(), "baba-settings-project-"))
})

afterEach(() => {
  process.env.BABAVOSS_SETTINGS = kept.env
  if (kept.project === undefined) delete process.env.BABAVOSS_PROJECT_DIR
  else process.env.BABAVOSS_PROJECT_DIR = kept.project
})

describe("the person's settings", () => {
  test("the agent reads every one and sets one as the person can, written through the file", async () => {
    const { agent, world } = story(baba)

    expect(agent.sees("/skills")!.how).toContain("/settings")
    expect(agent.sees("/settings")).toMatchObject({ mode: "system", theme: "neutral", motion: "system", scale: 1, side: "right" })
    expect(agent.offered("/settings")).toEqual(["set", "preview"])

    expect(await agent.call("/settings", "set", { mode: "dark", theme: "ocean" })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/settings")).toMatchObject({ mode: "dark", theme: "ocean" })
    expect(world.commands().filter(isWrite)).toEqual([
      { kind: "write-settings", settings: { ...DEFAULTS, appearance: { mode: "dark", theme: "ocean" } }, durable: true },
    ])
    expect(await agent.call("/settings", "set", {})).toMatchObject({ outcome: "refused", reason: expect.stringContaining("nothing to set") })
    expect(await agent.call("/settings", "set", { theme: "ocean", hue: 10 })).toMatchObject({ outcome: "refused" })
  })

  test("the person sets one and the agent sees it; a drag previews without waiting for the disk", async () => {
    const { agent, person, world } = story(baba)

    expect(agent.sees("/settings")).toMatchObject({ side: "right" })
    expect(await person.call("/settings", "set", { side: "left" })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/settings")).toMatchObject({ side: "left" })

    await person.call("/settings", "preview", { hue: 120, vivid: 50 })
    expect(agent.sees("/settings")).toMatchObject({ theme: "dynamic", numbers: { hue: 120, tint: 38, vivid: 50 } })
    expect(world.commands().filter(isWrite).at(-1)).toMatchObject({ durable: false })
  })

  test("a change to the file underneath shows, and the same settings told again change nothing", async () => {
    const { agent, world } = story(baba)
    const dark = { ...DEFAULTS, appearance: { mode: "dark" as const, theme: "absolutely" as const } }

    await world.send(isWatchSettings, { kind: "settings-read", settings: dark })
    expect(agent.sees("/settings")).toMatchObject({ mode: "dark", theme: "absolutely" })

    const seen = agent.sees("/settings")

    await world.send(isWatchSettings, { kind: "settings-read", settings: dark })
    expect(agent.sees("/settings")).toEqual(seen)
  })

  test("in a real file: what it holds that the settings do not know survives a write, and a hand's edit shows", async () => {
    writeFileSync(file, JSON.stringify({ port: 9100, kept: { by: "hand" }, appearance: { mode: "light", theme: "neutral" } }))

    const { agent } = story(baba, { effects: "real" })

    await poll(() => agent.sees("/settings")!.mode === "light")
    await agent.call("/settings", "set", { theme: "dynamic" })
    await poll(() => readFileSync(file, "utf8").includes('"hue": 268'))
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({ port: 9100, kept: { by: "hand" }, appearance: { mode: "light", theme: { hue: 268 } } })

    writeSettings(file, { ...DEFAULTS, preferences: { ...DEFAULTS.preferences, scale: 1.25 } })
    await poll(() => agent.sees("/settings")!.scale === 1.25)
    expect(JSON.parse(readFileSync(file, "utf8")).port).toBe(9100)
  })

  test("Dynamic starts from the theme it replaces, and from its own numbers where that was Neutral", () => {
    expect(settingsWith(DEFAULTS, { theme: "dynamic" })).toMatchObject({ appearance: { theme: { hue: 268, tint: 38, vivid: 74 } } })
    expect(settingsWith({ ...DEFAULTS, appearance: { mode: "system", theme: { hue: 10, tint: 10, vivid: 10 } } }, { vivid: 90 })).toMatchObject({
      appearance: { theme: { hue: 10, tint: 10, vivid: 90 } },
    })
  })
})
