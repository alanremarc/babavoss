// Black-box story() spec for the verification skill: case parsing, live runs, evidence enforcement, staleness, and round-trip

import { describe, expect, it } from "bun:test"
import { story } from "../../src/core/index.ts"
import { createVerificationSurface } from "./surface.ts"

const VALID_CASE_MD = `---
id: smoke-home
area: studio
covers: Home page HTTP 200 and status payload
---

# Smoke Home

## Steps

1. Run \`curl -i http://localhost:7777/\`. **Expect:** HTTP 200 containing \`__BABASTUDIO__\`.
2. Call \`GET /__api/status\`. **Expect:** JSON with \`health.status === "healthy"\`.
`

const BROKEN_CASE_MD = `---
id: broken-no-expect
area: studio
---

# Broken

## Steps

1. Run something without expected outcome.
`

describe("verification skill (black-box story)", () => {
  it("parses workspace cases, rejects rubber-stamp notes, tracks staleness, and round-trips", async () => {
    let gitHead = "111aaaa"
    const s = await story({
      skill: "verification",
      declaredCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/verification/**", "$WORKSPACE/.local/verification/**"] },
        "host.exec": { commands: ["git"] },
      },
      grantedCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/verification/**", "$WORKSPACE/.local/verification/**"] },
        "host.exec": { commands: ["git"] },
      },
      create: (host) => createVerificationSurface(host),
      host: {
        fsRead: async ({ path, listDir }) => {
          if (listDir && path === "verification") {
            return { path, entries: ["smoke.md", "broken.md"] }
          }
          if (listDir && path === ".local/verification") {
            return { path, entries: [] }
          }
          if (path === "verification/smoke.md") {
            return { path, content: VALID_CASE_MD }
          }
          if (path === "verification/broken.md") {
            return { path, content: BROKEN_CASE_MD }
          }

          throw new Error(`not found: ${path}`)
        },
        exec: async ({ args }) => {
          if (args?.includes("--short")) {
            return { exitCode: 0, stdout: `${gitHead}\n`, stderr: "" }
          }

          return { exitCode: 0, stdout: "", stderr: "" }
        },
      },
    })

    const { agent } = s

    // Sync workspace cases -> 1 valid case, 1 broken case
    expect((await agent.act("sync_cases", undefined, { gen: 0 })).ok).toBe(true)

    const initial = await agent.view("/", { full: true })
    const cases = initial.snapshot.facts.cases as Array<{ id: string }>
    const broken = initial.snapshot.facts.broken as Array<{ path: string; why: string }>
    expect(cases.map((c) => c.id)).toEqual(["smoke-home"])
    expect(broken.length).toBe(1)
    expect(broken[0]?.why).toContain("**Expect:**")

    // Start run
    expect((await agent.act("run", { cases: "all", label: "Release check" }, { gen: 1 })).ok).toBe(true)

    // Rubber-stamp note "ok" refused with 422
    const rubber = await agent.act("step", { caseId: "smoke-home", step: 1, result: "pass", note: "ok" }, { gen: 2 })
    expect(rubber.ok).toBe(false)
    expect(rubber.status).toBe(422)

    // Real observed output passes
    expect(
      (
        await agent.act(
          "step",
          { caseId: "smoke-home", step: 1, result: "pass", note: "HTTP/1.1 200 OK; body includes window.__BABASTUDIO__" },
          { gen: 2 },
        )
      ).ok,
    ).toBe(true)
    expect(
      (
        await agent.act(
          "step",
          { caseId: "smoke-home", step: 2, result: "pass", note: "200 OK; health.status=healthy rssBytes=102MB" },
          { gen: 3 },
        )
      ).ok,
    ).toBe(true)
    expect(
      (
        await agent.act(
          "account",
          { text: "Proved Home and status endpoints live on tree 111aaaa; browser drag not walked in this run." },
          { gen: 4 },
        )
      ).ok,
    ).toBe(true)

    // Tree moves -> holds flips to false
    gitHead = "222bbbb"
    expect((await agent.act("sync_cases", undefined, { gen: 5 })).ok).toBe(true)
    const stale = await agent.view("/runs/1", { full: true })
    const active = stale.snapshot.facts.active as { holds: boolean; counts: { pass: number } }
    expect(active.holds).toBe(false)
    expect(active.counts.pass).toBe(2)

    // Round-trip dump/load
    const trip = await s.roundTrip("/runs/1")
    expect(trip.identical).toBe(true)
  })
})
