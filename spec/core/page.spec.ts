// Unit specs for pure PageRegistry state machine, headless-to-browser promotion, and notice queue

import { describe, expect, it } from "bun:test"
import { PageRegistry } from "../../src/core/index.ts"

describe("PageRegistry", () => {
  it("tracks independent pages for the same skill with zero split-brain", () => {
    const reg = new PageRegistry(() => "2026-12-17T20:00:00Z")

    reg.register("p-a1", "board", "/work")
    reg.register("p-b2", "board", "/work")

    const a = reg.connectBrowser("p-a1", "br-1")
    const b = reg.connectBrowser("p-b2", "br-2")

    expect(a.assignedRole).toBe("leader")
    expect(b.assignedRole).toBe("leader")
    expect(reg.list().map((p) => p.pageId).sort()).toEqual(["p-a1", "p-b2"])

    const notices = reg.drainNotices()
    expect(notices.map((n) => `${n.kind}:${n.pageId}`)).toEqual([
      "opened_by_person:p-a1",
      "opened_by_person:p-b2",
    ])
    expect(reg.drainNotices()).toEqual([])
  })

  it("promotes a headless page to a real browser tab preserving pageId and gen", () => {
    const reg = new PageRegistry(() => "2026-12-17T20:00:00Z")
    reg.register("p-h9", "notes", "/work")

    const woke = reg.wakeHeadless("p-h9", "hl-1")
    expect(woke.effect?.to).toBe("HEADLESS")
    expect(reg.advanceGen("p-h9")).toBe(1)

    const promoted = reg.connectBrowser("p-h9", "br-1")
    expect(promoted.assignedRole).toBe("leader")
    expect(promoted.effect?.from).toBe("HEADLESS")
    expect(promoted.effect?.to).toBe("BROWSER")
    expect(promoted.effect?.reason).toBe("promote_browser")
    expect(promoted.effect?.drainHeadless).toBe(true)
    expect(promoted.effect?.stopHeadless).toBe(true)
    expect(promoted.snapshot.gen).toBe(1)
  })

  it("assigns follower to a second tab on the same pageId and supports steal & failover", () => {
    const reg = new PageRegistry(() => "2026-12-17T20:00:00Z")
    reg.register("p-a1", "board", "/work")

    expect(reg.connectBrowser("p-a1", "br-1").assignedRole).toBe("leader")
    expect(reg.connectBrowser("p-a1", "br-2").assignedRole).toBe("follower")

    const stolen = reg.connectBrowser("p-a1", "br-2", true)
    expect(stolen.assignedRole).toBe("leader")
    expect(stolen.effect?.demoteClientId).toBe("br-1")
    expect(stolen.snapshot.followerClientIds).toEqual(["br-1"])

    const afterClose = reg.disconnectClient("p-a1", "br-2")
    expect(afterClose.effect?.promoteClientId).toBe("br-1")
    expect(afterClose.snapshot?.state).toBe("BROWSER")

    const lastClose = reg.disconnectClient("p-a1", "br-1")
    expect(lastClose.snapshot?.state).toBe("CLOSED")
    expect(lastClose.effect?.notice).toBe("closed_by_person")
  })
})
