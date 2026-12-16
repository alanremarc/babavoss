// The bridge to the supervised babas, in process: a change to the person's settings file is told to every open shell,
// and a change a baba's stream tells goes out as the call's maker where a call made it, else as the baba's own.
import { afterEach, beforeEach, expect, it } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BABA_ACTOR, type Cause } from "../../../core/index.ts"
import { writeSettings } from "../../../core/settings.ts"
import type { Supervisor, SupervisorOptions } from "../../../host/runtime/supervisor.ts"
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

it("tells a change a call made as that call's maker's, and one a command made, whoever started it, as the baba's own", async () => {
  let tell: SupervisorOptions["onEvent"]
  let reads = 0
  // A baba whose root reads the same each time, so each change the stream tells is told on as a bump.
  const supervise = (options: SupervisorOptions) => {
    tell = options.onEvent

    return {
      read: async () => (reads++, { ok: true, view: { title: "probe" } }),
      allStatus: () => [],
      has: () => true,
      stopAll: async () => {},
    } as unknown as Supervisor
  }
  const bridge = createExternalBridge({ babas: [], stateDir: join(dir, "state"), supervise })
  const bumps: unknown[] = []
  const stop = bridge.proxy.subscribe((event, data) => void (event === "gen-bump" && bumps.push(data)))
  const change = async (version: number, cause?: Cause) => {
    const was = reads

    tell?.({ kind: "change", name: "probe", version, working: false, ...(cause && { cause }) })
    await poll(() => reads > was).toBe(true)
  }

  try {
    // The first frame only reads the root: a root that read otherwise is told by the tab's own sync.
    await change(1)
    await change(2, { actor: "person", call: false })
    await change(3, { actor: "person", call: true })
    await poll(() => bumps.length).toBe(2)
    expect(bumps).toEqual([
      { name: "probe", actor: BABA_ACTOR, syncPending: false },
      { name: "probe", actor: "person", syncPending: false },
    ])
  } finally {
    stop()
    await bridge.proxy.close()
  }
})
