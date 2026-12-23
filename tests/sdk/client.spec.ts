// Unit specs for what a page is written with: its connection to the baba and to the settings, and where there is none

import { afterEach, describe, expect, it } from "bun:test"
import { type BabaScreen, connectBaba, connectSkillSettings, getBabaId, getPageKind, type ViewChange } from "../../sdk/client/index.ts"
import type { SkillSettingsBridge } from "../../sdk/contracts/index.ts"

interface Page {
  __BABA_ID?: string
  __BABA_PAGE?: "screen" | "settings"
  __babaScreen?: BabaScreen
  __babaSkillSettings?: SkillSettingsBridge
}

const page = globalThis as unknown as Page

afterEach(() => {
  delete page.__BABA_ID
  delete page.__BABA_PAGE
  delete page.__babaScreen
  delete page.__babaSkillSettings
})

describe("sdk/client", () => {
  it("wraps the screen the voss put into the page", async () => {
    const asked: unknown[] = []
    const listeners = new Set<(change: ViewChange) => void>()
    let gen = 1
    const view = (route: string) => ({ route, title: "Counter", facts: { gen }, actions: [] })
    page.__babaScreen = {
      get gen() {
        return gen
      },
      view: async (route = "?") => {
        asked.push(["view", route])

        return { gen, view: view(route) }
      },
      act: async (action, payload, route = "?") => {
        asked.push(["act", action, payload, route])
        gen += 1
        listeners.forEach((listener) => listener({ gen, view: view(route) }))

        return { gen, result: { ok: true }, view: view(route) }
      },
      subscribe: (listener) => {
        listeners.add(listener)

        return () => listeners.delete(listener)
      },
    }

    const screen = connectBaba()
    const heard: number[] = []
    const stop = screen.subscribe((change) => heard.push(change.gen))

    expect((await screen.view()).view.route).toBe("/")
    expect(await screen.act("inc", { by: 1 })).toMatchObject({ gen: 2, result: { ok: true } })
    expect(screen.gen).toBe(2)
    stop()
    await screen.act("inc", undefined, "/more")
    expect(heard).toEqual([2])
    expect(asked).toEqual([
      ["view", "/"],
      ["act", "inc", { by: 1 }, "/"],
      ["act", "inc", undefined, "/more"],
    ])
  })

  it("throws where no voss served the page", () => {
    expect(() => connectBaba()).toThrow("__babaScreen")
    expect(() => connectSkillSettings()).toThrow("__babaSkillSettings")
  })

  it("says which page of which baba this is", () => {
    expect([getBabaId(), getPageKind()]).toEqual([undefined, "screen"])
    page.__BABA_ID = "notes-1"
    page.__BABA_PAGE = "settings"
    expect([getBabaId(), getPageKind()]).toEqual(["notes-1", "settings"])
  })
})
