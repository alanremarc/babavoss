// How long a runtime stays up for what woke it: each request's signal, its strength, and the deadline they keep.
import { expect, it } from "bun:test"
import { CLIENT_GRACE_MS, signalOf, strengthsOf, wakeful, STRENGTHS, type Request } from "../../framework/core/runtime/wake.ts"

const asked = (r: Partial<Request>): Request => ({ method: "GET", path: "/", open: false, plain: false, stream: false, html: false, probe: false, agent: false, ...r })

it("classifies each request where it enters: the agent's word by what it reads or calls, the page by what it does", () => {
  expect(signalOf(asked({ plain: true, open: true }))).toBe("opened")
  expect(signalOf(asked({ plain: true, path: "/tabs/1" }))).toBe("agent")
  expect(signalOf(asked({ plain: true, path: "/_/wait" }))).toBe("agent")
  expect(signalOf(asked({ method: "POST", path: "/tabs/1" }))).toBe("person")
  expect(signalOf(asked({ method: "POST", path: "/_s/canvas/" }))).toBe("person")
  expect(signalOf(asked({ method: "PATCH", path: "/_/settings.json" }))).toBe("person")
  expect(signalOf(asked({ method: "POST", path: "/_/checks/canvas" }))).toBe("person")
  expect(signalOf(asked({ agent: true, path: "/tabs/1" }))).toBe("agent")
  for (const watching of [
    asked({ stream: true }),
    asked({ html: true }),
    asked({ path: "/_/settings.json" }),
    asked({ path: "/_s/canvas/" }),
    asked({ path: "/tabs/1" }),
    asked({ probe: true, agent: true }),
  ])
    expect(signalOf(watching)).toBe("watching")
})

it("keeps the furthest deadline, which watching never moves", () => {
  const wake = wakeful(STRENGTHS, 0)

  expect(wake.until).toBe(STRENGTHS.weak)
  wake.signal("agent", 1000)
  expect(wake.until).toBe(1000 + STRENGTHS.strong)
  wake.signal("opened", 2000)
  wake.signal("watching", 3000)
  expect(wake.until).toBe(1000 + STRENGTHS.strong)
  wake.signal("person", 4000)
  expect(wake.until).toBe(4000 + STRENGTHS.strong)
})

it("keeps a client disconnect grace alongside activity and carries it across restart", () => {
  const wake = wakeful(STRENGTHS, 0)
  const resumed = wakeful(STRENGTHS, STRENGTHS.weak)

  wake.signal("client", 1000)
  expect(wake.until).toBe(STRENGTHS.weak)
  wake.signal("client", STRENGTHS.weak)
  resumed.carry(wake.state)
  expect(resumed.until).toBe(STRENGTHS.weak + CLIENT_GRACE_MS)
  resumed.signal("client", STRENGTHS.weak + 30_000)
  expect(resumed.until).toBe(STRENGTHS.weak + 30_000 + CLIENT_GRACE_MS)
})

it("takes shorter strengths from BABAVOSS_WAKE_MS, for specs, and ignores what it says wrong", () => {
  expect(strengthsOf({ BABAVOSS_WAKE_MS: "weak=2000, strong=20000,other=1" })).toEqual({ ...STRENGTHS, weak: 2000, strong: 20000 })
  expect(strengthsOf({})).toEqual(STRENGTHS)
})
