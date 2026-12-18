// Black-box story() spec for the review skill: score arithmetic, signatures, stale detection, answers, and round-trip

import { describe, expect, it } from "bun:test"
import { story } from "../../sdk/core/index.ts"
import { createReviewSurface } from "./surface.ts"

describe("review skill (black-box story)", () => {
  it("computes deterministic scores, enforces unsigned/stale rules, answers, closes, and round-trips", async () => {
    let gitHead = "abc1234"
    const s = await story({
      skill: "review",
      declaredCapabilities: { "host.exec": { commands: ["git"] } },
      grantedCapabilities: { "host.exec": { commands: ["git"] } },
      create: (host) => createReviewSurface(host),
      host: {
        exec: async ({ args }) => {
          if (args?.includes("--short")) {
            return { exitCode: 0, stdout: `${gitHead}\n`, stderr: "" }
          }
          if (args?.includes("--abbrev-ref")) {
            return { exitCode: 0, stdout: "feat/demo\n", stderr: "" }
          }

          return { exitCode: 0, stdout: " M src/app.ts\n", stderr: "" }
        },
      },
    })

    const { agent } = s

    // Sync git and open a 2-perspective review
    expect((await agent.act("sync_git", undefined, { gen: 0 })).ok).toBe(true)
    expect((await agent.act("open_review", { title: "Auth check", perspectives: "security,testing" }, { gen: 1 })).ok).toBe(true)

    // Unsigned -> incomplete, score is null
    const initial = await agent.view("/1", { full: true })
    const active0 = initial.snapshot.facts.active as { standing: { complete: boolean; score: number | null; said: string } }
    expect(active0.standing.complete).toBe(false)
    expect(active0.standing.score).toBeNull()
    expect(active0.standing.said).toContain("0 of 2 signed")

    // Add blocker (-40) + note (-2) on security, should (-10) on testing
    expect(
      (
        await agent.act(
          "finding",
          { perspective: "security", severity: "blocker", where: "auth.ts:12", summary: "Token bypass" },
          { gen: 2 },
        )
      ).ok,
    ).toBe(true)
    expect(
      (
        await agent.act(
          "finding",
          { perspective: "security", severity: "note", where: "auth.ts:40", summary: "Rename helper" },
          { gen: 3 },
        )
      ).ok,
    ).toBe(true)
    expect(
      (
        await agent.act(
          "finding",
          { perspective: "testing", severity: "should", where: "auth.spec.ts", summary: "Missing negative test" },
          { gen: 4 },
        )
      ).ok,
    ).toBe(true)

    // Builder cannot close a finding directly (422)
    const badAnswer = await agent.act("answer", { finding: 1, state: "closed", text: "nope" }, { gen: 5 })
    expect(badAnswer.ok).toBe(false)
    expect(badAnswer.status).toBe(422)

    expect((await agent.act("answer", { finding: 1, state: "fixed", text: "Added check" }, { gen: 5 })).ok).toBe(true)

    // Both sign on abc1234-dirty -> security scores 100 - 40 - 2 = 58, testing scores 100 - 10 = 90, review scores min = 58
    expect((await agent.act("sign", { perspective: "security", note: "Read auth.ts" }, { gen: 6 })).ok).toBe(true)
    expect((await agent.act("sign", { perspective: "testing", note: "Read auth.spec.ts" }, { gen: 7 })).ok).toBe(true)

    const scoredView = await agent.view("/1", { full: true })
    const active1 = scoredView.snapshot.facts.active as { standing: { complete: boolean; score: number | null } }
    expect(active1.standing.complete).toBe(true)
    expect(active1.standing.score).toBe(58)

    // Reviewer closes finding #1 -> security becomes 98, lowest is now testing (90)
    expect((await agent.act("resolve", { finding: 1, state: "closed", note: "Verified fix" }, { gen: 8 })).ok).toBe(true)
    const afterClose = await agent.view("/1", { full: true })
    const active2 = afterClose.snapshot.facts.active as { standing: { score: number | null } }
    expect(active2.standing.score).toBe(90)

    // Tree moves -> sync_git marks signatures stale and score drops back to null
    gitHead = "def5678"
    expect((await agent.act("sync_git", undefined, { gen: 9 })).ok).toBe(true)
    const staleView = await agent.view("/1", { full: true })
    const active3 = staleView.snapshot.facts.active as { standing: { complete: boolean; score: number | null; stale: string[] } }
    expect(active3.standing.complete).toBe(false)
    expect(active3.standing.score).toBeNull()
    expect(active3.standing.stale).toEqual(["security", "testing"])

    // Round-trip dump -> load preserves state
    const trip = await s.roundTrip("/1")
    expect(trip.identical).toBe(true)
  })
})
