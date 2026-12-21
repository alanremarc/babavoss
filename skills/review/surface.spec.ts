// Black-box story() spec for the review skill: score arithmetic, signatures, stale detection, round-trip, and the exact text an agent reads

import { describe, expect, it } from "bun:test"
import { formatViewSnapshot, story } from "../../sdk/core/index.ts"
import { UI_ROUTE } from "./routes.ts"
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
    const initial = await agent.view(UI_ROUTE, { full: true })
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

    const scoredView = await agent.view(UI_ROUTE, { full: true })
    const active1 = scoredView.snapshot.facts.active as { standing: { complete: boolean; score: number | null } }
    expect(active1.standing.complete).toBe(true)
    expect(active1.standing.score).toBe(58)

    // Reviewer closes finding #1 -> security becomes 98, lowest is now testing (90)
    expect((await agent.act("resolve", { finding: 1, state: "closed", note: "Verified fix" }, { gen: 8 })).ok).toBe(true)
    const afterClose = await agent.view(UI_ROUTE, { full: true })
    const active2 = afterClose.snapshot.facts.active as { standing: { score: number | null } }
    expect(active2.standing.score).toBe(90)

    // Tree moves -> sync_git marks signatures stale and score drops back to null
    gitHead = "def5678"
    expect((await agent.act("sync_git", undefined, { gen: 9 })).ok).toBe(true)
    const staleView = await agent.view(UI_ROUTE, { full: true })
    const active3 = staleView.snapshot.facts.active as { standing: { complete: boolean; score: number | null; stale: string[] } }
    expect(active3.standing.complete).toBe(false)
    expect(active3.standing.score).toBeNull()
    expect(active3.standing.stale).toEqual(["security", "testing"])

    // Round-trip dump -> load preserves state
    const trip = await s.roundTrip("/1")
    expect(trip.identical).toBe(true)
  })

  it("gives an agent one designed read per route, and answers that name what was wrong", async () => {
    const s = await story({ skill: "review", create: (host) => createReviewSurface(host) })
    const { agent } = s
    const read = async (route: string): Promise<string> => {
      const { gen, snapshot } = await agent.view(route, { full: true })

      // The host prints facts in key order; a read is designed as it prints, so its keys are written sorted.
      expect(Object.keys(snapshot.facts)).toEqual(Object.keys(snapshot.facts).sort())

      return formatViewSnapshot("review (T)", gen, snapshot)
    }
    const refused = async (handle: string, payload: unknown, gen: number): Promise<string> => {
      const outcome = await agent.act(handle, payload, { gen })

      expect(outcome.status).toBe(422)

      return outcome.status === 422 ? outcome.reason : ""
    }

    expect(await refused("create_review", {}, 0)).toBe(
      'no handle "create_review" — this task has: open_review, sync_git, account, add_perspective, finding, answer, resolve, sign',
    )
    expect(await refused("sign", { perspective: "lean", note: "x" }, 0)).toBe("sign needs a review: none is open yet (open_review title=)")
    expect(await refused("open_review", {}, 0)).toBe("open_review needs title=")

    expect((await agent.act("open_review", { title: "Rename page to task", perspectives: "lean,testing" }, { gen: 0 })).ok).toBe(true)
    expect((await agent.act("account", { id: 1, text: "82 files; suites green; old tabs unproved" }, { gen: 1 })).ok).toBe(true)

    expect(await refused("finding", { id: 1, perspective: "lean", severity: "should" }, 2)).toBe("finding needs where=, summary=")
    expect(await refused("finding", { id: 1, perspective: "clean", severity: "note", where: "x", summary: "y" }, 2)).toBe(
      'review #1 has no perspective "clean" — it has: lean, testing',
    )

    const recorded = await agent.act(
      "finding",
      { id: 1, perspective: "lean", severity: "should", where: "legacy.go:8", summary: "inline the one-use constant" },
      { gen: 2 },
    )
    expect(recorded.ok && recorded.summary).toBe("finding #1 recorded (should, lean) — lean: unsigned")
    expect(recorded.ok && recorded.route).toBe("/1/perspectives/lean")
    expect((await agent.act("finding", { id: 1, perspective: "testing", severity: "note", where: "a.spec.ts", summary: "name the case" }, { gen: 3 })).ok).toBe(true)

    expect(await refused("answer", { id: 1, finding: 1, state: "closed", text: "done" }, 4)).toBe(
      'answer state "closed" is not fixed or disputed: only lean closes finding #1 (resolve)',
    )
    expect((await agent.act("answer", { id: 1, finding: 1, state: "fixed", text: "inlined" }, { gen: 4 })).ok).toBe(true)
    const signed = await agent.act("sign", { id: 1, perspective: "lean", note: "read the diff" }, { gen: 5 })
    expect(signed.ok && signed.summary).toBe("lean signed tree-1 — review #1: incomplete: 1 of 2 signed; unsigned: testing")

    // A reviewer's desk holds its own findings and no other perspective's.
    expect(await read("/1/perspectives/lean")).toBe(
      [
        "review (T) /1/perspectives/lean (gen 6) — Review #1 as lean: Rename page to task",
        "facts:",
        '  account: "82 files; suites green; old tabs unproved"',
        '  base: "main"',
        "  changed: null",
        '  finding 1: "should · legacy.go:8 · fixed — inline the one-use constant ← builder: inlined"',
        '  framing: "Grounded cutter checking whether every file and concept earns its keep"',
        '  score: "100 − 1×10 = 90"',
        '  signature: "tree-1 by lean — read the diff"',
        "  tree: null",
        '  weights: "blocker 40, should 10, note 2; counted until its reviewer closes it"',
        "handles:",
        "  - finding(id:1, perspective:lean, severity:blocker|should|note, summary:string, where:string, by?:string) — Record one failure at the line where it lives",
        "  - resolve(finding:number, id:1, state:closed|open, by?:string, note?:string) — Reviewer: close a finding once verified on the tree, or reopen it",
        "  - sign(id:1, note:string, perspective:lean, by?:string, head?:string) — Sign that this perspective read the tree as it is now",
        "  - sync_git(base?:string) — Read the tree as it is now; a signature on another tree turns stale",
        "links: /1/findings/1",
      ].join("\n"),
    )

    // Route-aware act inherits id and perspective from the desk route without repeating them.
    const contextual = await agent.act(
      "finding",
      { severity: "note", where: "ctx.ts:4", summary: "route-scoped" },
      { gen: 6, route: "/1/perspectives/lean" },
    )
    expect(contextual.ok && contextual.summary).toBe("finding #3 recorded (note, lean) — lean: 100 − 1×10 − 1×2 = 88")
    expect(contextual.ok && contextual.route).toBe("/1/perspectives/lean")

    const all = await read("/")
    expect(all).toContain('  review 1: "Rename page to task — incomplete: 1 of 2 signed; unsigned: testing · 3 of 3 findings open"')
    expect(all).not.toContain("rule")

    const whole = await read("/1")
    expect(whole).toContain('  finding 2: "note · testing · a.spec.ts · open — name the case"')
    expect(whole).toContain('  perspective lean: "signed tree-1 · 100 − 1×10 − 1×2 = 88"')
    expect(whole).toContain('  standing: "incomplete: 1 of 2 signed; unsigned: testing"')
    expect(whole).toContain("links: /1/perspectives/lean, /1/perspectives/testing, /1/findings/1, /1/findings/2, /1/findings/3")

    expect(await read("/1/perspectives/security")).toContain('— Review #1 has no perspective "security"')

    // The browser UI reads the whole state on its own route.
    const ui = await agent.view(UI_ROUTE, { full: true })
    expect((ui.snapshot.facts.active as { findings: unknown[] }).findings).toHaveLength(3)
    expect(ui.snapshot.handles.map((h) => h.name)).toContain("select_review")
  })
})
