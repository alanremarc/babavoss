// The bridge to the supervised babas, in process: a change to the person's settings file is told to every open shell.
import { afterEach, beforeEach, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { writeSettings } from "../../../core/settings.ts"
import { createExternalBridge } from "../../../host/shell/src/external.ts"
import { DEFAULTS } from "../../../ui/conventions.ts"
import { poll } from "../../support/poll.ts"

const was = process.env.BABAVOSS_SETTINGS

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "babavoss-bridge-"))
  process.env.BABAVOSS_SETTINGS = join(dir, "settings.json")
})

afterEach(() => {
  process.env.BABAVOSS_SETTINGS = was
  rmSync(dir, { recursive: true, force: true })
})

it("tells every open shell `settings` when the settings file changes, by whoever writes it", async () => {
  const bridge = createExternalBridge({ babas: [], stateDir: join(dir, "state") })
  const told: string[][] = [[], []]
  const stops = told.map((events) => bridge.proxy.subscribe((event) => void events.push(event)))

  try {
    writeSettings(join(dir, "settings.json"), { ...DEFAULTS, appearance: { ...DEFAULTS.appearance, mode: "dark" } })
    await poll(() => told.map((events) => events.includes("settings"))).toEqual([true, true])
  } finally {
    for (const stop of stops) stop()
    await bridge.proxy.close()
  }
})
