// Spec for the small HUD rules: recent sessions, keys, the refresher, and formats

import { describe, expect, it } from "bun:test"
import { clockTime, formatBytes, timeAgo } from "../../hud/core/format.ts"
import { isPaletteKey, isPaletteMessage, isReloadScreenMessage, RELOAD_SCREEN_MESSAGE } from "../../hud/core/keys.ts"
import { previousSessionId, pushRecent } from "../../hud/core/recents.ts"
import { createRefresher } from "../../hud/core/refresher.ts"

it("keeps each recent session once, the newest first, up to a limit", () => {
  expect(pushRecent(["a", "b", "c"], "c")).toEqual(["c", "a", "b"])
  const many = Array.from({ length: 80 }, (_, i) => `s${i}`).reduce<readonly string[]>(pushRecent, [])
  expect(many).toHaveLength(50)
  expect(many[0]).toBe("s79")
  expect(previousSessionId(["a", "gone", "b"], "a", new Set(["a", "b"]))).toBe("b")
})

describe("the palette key", () => {
  const press = { key: "k", code: "KeyK", metaKey: false, ctrlKey: true, shiftKey: false, altKey: false }

  it("is Ctrl+K or ⌘K on any layout, with no other modifier", () => {
    expect(isPaletteKey(press)).toBe(true)
    expect(isPaletteKey({ ...press, ctrlKey: false, metaKey: true })).toBe(true)
    expect(isPaletteKey({ ...press, key: "л" })).toBe(true)
    expect(isPaletteKey({ ...press, key: "t" })).toBe(false)
    expect(isPaletteKey({ ...press, ctrlKey: false })).toBe(false)
    expect(isPaletteKey({ ...press, shiftKey: true })).toBe(false)
  })

  it("comes from a screen as one exact message", () => {
    expect(isPaletteMessage({ type: "babavoss:palette" })).toBe(true)
    for (const data of [null, undefined, "babavoss:palette", {}, { type: "palette" }]) expect(isPaletteMessage(data)).toBe(false)
  })
})

it("knows a screen's request for a new frame by one exact message", () => {
  expect(RELOAD_SCREEN_MESSAGE).toBe("babavoss:reload-screen")
  expect(isReloadScreenMessage({ type: "babavoss:reload-screen" })).toBe(true)
  for (const data of [null, undefined, "babavoss:reload-screen", {}, { type: "babavoss:palette" }]) expect(isReloadScreenMessage(data)).toBe(false)
  expect(isPaletteMessage({ type: "babavoss:reload-screen" })).toBe(false)
})

it("runs one load at a time and once more for everything asked meanwhile", async () => {
  const gates: (() => void)[] = []
  const refresher = createRefresher(() => new Promise<void>((resolve) => gates.push(resolve)))
  const all = Promise.all([refresher.refresh(), refresher.refresh(), refresher.refresh()])

  expect(gates).toHaveLength(1)
  gates[0]?.()
  while (gates.length < 2) await Promise.resolve()
  gates[1]?.()
  await all
  expect(gates).toHaveLength(2)
})

it("goes on after a load that failed", async () => {
  let loads = 0
  const refresher = createRefresher(async () => {
    loads++
    throw new Error("down")
  })
  await refresher.refresh()
  await refresher.refresh()
  expect(loads).toBe(2)
})

it("formats sizes and times", () => {
  const now = Date.parse("2026-01-08T12:00:00Z")

  expect([12, 2048, 5 * 1024 * 1024].map(formatBytes)).toEqual(["12 B", "2 KB", "5.0 MB"])
  expect(["2026-01-08T11:59:30Z", "2026-01-08T11:30:00Z", "2026-01-08T02:00:00Z", "2026-01-05T12:00:00Z", "x"].map((iso) => timeAgo(iso, now))).toEqual([
    "now",
    "30m",
    "10h",
    "3d",
    "",
  ])
  expect(clockTime(new Date(now).toISOString(), now)).toMatch(/^\d\d:\d\d:\d\d$/)
  expect(clockTime("2025-12-24T12:00:00Z", now)).toMatch(/^Dec 2\d \d\d:\d\d:\d\d$/)
})
