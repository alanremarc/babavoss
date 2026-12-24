// Unit specs for the menu of a baba: that it offers a fork, and what a fork asks of the voss

import { describe, expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { BabaMenu } from "../../frontend/hud/baba-menu.tsx"
import { StudioContext, type StudioContextValue } from "../../frontend/tab/context.ts"
import type { VossApi } from "../../frontend/voss/connection.ts"
import { forkBaba } from "../../frontend/voss/requests.ts"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"

const baba = (more: Partial<ApiBabaSummary>): ApiBabaSummary =>
  ({
    babaId: "notes-1",
    tool: "notes",
    name: "Bolu",
    folder: "/work/shop",
    status: "awake",
    gen: 1,
    saved: true,
    avatar: "",
    firmwareAvatar: "",
    updatedAt: "2026-12-22T10:00:00Z",
    address: "rocinante/bolu",
    ...more,
  }) as ApiBabaSummary

const actionsOf = (of: ApiBabaSummary): readonly string[] => {
  const studio = { entriesIn: new Map() } as unknown as StudioContextValue
  const menu = createElement(BabaMenu, { baba: of, inView: true, onPick: () => {}, close: () => {} })
  const html = renderToStaticMarkup(createElement(StudioContext.Provider, { value: studio }, menu))

  return [...html.matchAll(/data-action="([^"]+)"/g)].map((found) => found[1]!)
}

describe("the menu of a baba", () => {
  test("offers a fork, whether the baba is awake, asleep or waits", () => {
    expect(actionsOf(baba({}))).toContain("fork")
    expect(actionsOf(baba({ status: "asleep" }))).toContain("fork")
    expect(actionsOf(baba({ status: "asleep", waits: "There is no firmware." }))).toContain("fork")
  })

  test("a fork is asked of the voss, and a refusal reads as the voss said it", async () => {
    const asked: unknown[] = []
    const answering = (answer: object): VossApi =>
      (async (path: string, init?: RequestInit) => {
        asked.push([path, init?.method, init?.body])

        return answer
      }) as VossApi

    expect(await forkBaba(answering({ babaId: "notes-2" }), "notes-1")).toMatchObject({ babaId: "notes-2" })
    expect(asked).toEqual([["/__api/babas/notes-1/fork", "POST", "{}"]])
    expect(forkBaba(answering({ error: { message: "No baba was made." } }), "notes-1")).rejects.toThrow("No baba was made.")
  })
})
