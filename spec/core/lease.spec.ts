// Unit specs for the Single Active Leader Lease state machine and notice queue

import { describe, expect, it } from "bun:test"
import { LeaseManager } from "../../src/core/index.ts"

describe("LeaseManager", () => {
  it("transitions IDLE -> HEADLESS_LEADER -> BROWSER_LEADER -> IDLE with notices", () => {
    const leases = new LeaseManager(() => "2026-12-17T20:00:00.000Z")

    const initial = leases.getSnapshot("main", "board")
    expect(initial.state).toBe("IDLE")
    expect(initial.owner).toBe("idle")

    const woke = leases.wakeHeadless("main", "board", "headless-1")
    expect(woke.effect?.from).toBe("IDLE")
    expect(woke.effect?.to).toBe("HEADLESS_LEADER")
    expect(woke.effect?.reason).toBe("cli_wake")
    expect(woke.snapshot.owner).toBe("headless")
    expect(leases.peekNotices("main")).toHaveLength(0)

    const browser = leases.connectBrowser("main", "board", "tab-1")
    expect(browser.assignedRole).toBe("leader")
    expect(browser.effect?.from).toBe("HEADLESS_LEADER")
    expect(browser.effect?.to).toBe("BROWSER_LEADER")
    expect(browser.effect?.drainHeadless).toBe(true)
    expect(browser.effect?.stopHeadless).toBe(true)
    expect(browser.effect?.notice).toBe("opened_by_person")

    const noticesAfterOpen = leases.drainNotices("main")
    expect(noticesAfterOpen).toEqual([
      { kind: "opened_by_person", skill: "board", session: "main", at: "2026-12-17T20:00:00.000Z" },
    ])
    expect(leases.drainNotices("main")).toEqual([])

    const closed = leases.disconnectClient("main", "board", "tab-1")
    expect(closed.effect?.from).toBe("BROWSER_LEADER")
    expect(closed.effect?.to).toBe("IDLE")
    expect(closed.effect?.notice).toBe("closed_by_person")
    expect(leases.drainNotices("main")).toEqual([
      { kind: "closed_by_person", skill: "board", session: "main", at: "2026-12-17T20:00:00.000Z" },
    ])
  })

  it("assigns second browser tab as follower and supports explicit lease steal + promotion on close", () => {
    const leases = new LeaseManager(() => "2026-12-17T20:00:00.000Z")

    const tab1 = leases.connectBrowser("s1", "notes", "tab-1")
    expect(tab1.assignedRole).toBe("leader")

    const tab2 = leases.connectBrowser("s1", "notes", "tab-2")
    expect(tab2.assignedRole).toBe("follower")
    expect(tab2.snapshot.leaderClientId).toBe("tab-1")
    expect(tab2.snapshot.followerClientIds).toEqual(["tab-2"])

    const steal = leases.connectBrowser("s1", "notes", "tab-2", true)
    expect(steal.assignedRole).toBe("leader")
    expect(steal.effect?.reason).toBe("tab_steal")
    expect(steal.effect?.demoteClientId).toBe("tab-1")
    expect(steal.effect?.promoteClientId).toBe("tab-2")
    expect(steal.snapshot.leaderClientId).toBe("tab-2")
    expect(steal.snapshot.followerClientIds).toEqual(["tab-1"])

    const closeTab2 = leases.disconnectClient("s1", "notes", "tab-2")
    expect(closeTab2.effect?.promoteClientId).toBe("tab-1")
    expect(closeTab2.snapshot.state).toBe("BROWSER_LEADER")
    expect(closeTab2.snapshot.leaderClientId).toBe("tab-1")
    expect(closeTab2.effect?.notice).toBeUndefined()
  })

  it("tracks gen independently per (session, skill)", () => {
    const leases = new LeaseManager()

    expect(leases.advanceGen("s1", "a")).toBe(1)
    expect(leases.advanceGen("s1", "a")).toBe(2)
    expect(leases.getSnapshot("s1", "b").gen).toBe(0)
    leases.setGen("s1", "b", 7)
    expect(leases.getSnapshot("s1", "b").gen).toBe(7)
  })
})
