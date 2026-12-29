// End-to-end spec of several agents on one session: what each reads, who may write, who is told, and what a restart changes

import { describe, expect, it, setDefaultTimeout } from "bun:test"
import type { ConflictResponse, SessionsResponse, SSEViewChangeEvent, ViewResponse } from "../../hud/contracts/index.ts"
import { BUILT_SKILLS, SPEC_TIMEOUT_MS, useHosts } from "./support.ts"
import type { Host } from "./support.ts"

setDefaultTimeout(SPEC_TIMEOUT_MS)

const makeHost = useHosts()

async function makeCanvas(): Promise<Host> {
  const host = await makeHost({ distDir: BUILT_SKILLS })
  await host.ok("new", "canvas", "--name", "kizi")

  return host
}

const titlesOf = (view: ViewResponse): string[] =>
  (view.view.facts.cards as { title: string }[]).map((card) => card.title)

describe("agents that read", () => {
  it("each ask for what changed since their own gen, and do not disturb each other", async () => {
    const host = await makeCanvas()
    // Agent A reads at gen 0 and agent B at gen 1. No read after that moves the other.
    expect(await host.ok("kizi")).toStartWith("[gen 0]")
    await host.ok("kizi", "add", "title=One")
    expect(await host.ok("kizi")).toStartWith("[gen 1]")
    await host.ok("kizi", "add", "title=Two")

    const forA = await host.ok("kizi", "--since", "0")
    const forB = await host.ok("kizi", "--since", "1")
    expect(forA).toContain("@ gen 2, changes since gen 0")
    expect(forA).toContain("c1 One")
    expect(forA).toContain("c2 Two")
    expect(forB).toContain("@ gen 2, changes since gen 1")
    expect(forB).not.toContain("c1 One")
    expect(forB).toContain("c2 Two")

    const [againA, againB] = await Promise.all([host.ok("kizi", "--since", "0"), host.ok("kizi", "--since", "1")])
    expect(againA).toBe(forA)
    expect(againB).toBe(forB)
    expect(await host.ok("kizi", "--since", "2")).toContain("(no changes)")
  })
})

describe("agents that write", () => {
  it("are stopped when the session moved on, and told what changed", async () => {
    const host = await makeCanvas()
    await host.ok("kizi", "add", "title=Shared")
    const [forA, forB] = await Promise.all([host.json<ViewResponse>("kizi"), host.json<ViewResponse>("kizi")])
    expect([forA.gen, forB.gen]).toEqual([1, 1])

    expect(await host.ok("kizi", "add", "title=FromA", "--gen", "1")).toStartWith("[gen 2]")

    const stale = await host.run("kizi", "add", "title=FromB", "--gen", "1")
    expect(stale.code).toBe(3)
    expect(stale.out).toStartWith("[gen 2]\n")
    expect(stale.out).toContain("changes since gen 1")
    expect(stale.out).toContain("c2 FromA")
    expect(stale.out).not.toContain("c1 Shared")
    expect(stale.err).toContain("at gen 2 and not at gen 1")

    const asJson = await host.run("kizi", "add", "title=FromB", "--gen", "1", "--json")
    expect(asJson.code).toBe(3)
    expect(JSON.parse(asJson.out) as ConflictResponse).toMatchObject({
      status: 409,
      expectedGen: 1,
      currentGen: 2,
      diff: { fromGen: 1, toGen: 2 },
    })
    expect(titlesOf(await host.json<ViewResponse>("kizi"))).toEqual(["Shared", "FromA"])

    expect(await host.ok("kizi", "add", "title=FromB", "--gen", "2")).toStartWith("[gen 3]")
  })

  it("at the same moment get one winner", async () => {
    const host = await makeCanvas()
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) => host.run("kizi", "add", `title=Agent${i}`, "--gen", "0"))
    )

    expect(answers.map(({ code }) => code).sort()).toEqual([0, 3, 3, 3, 3, 3])
    const view = await host.json<ViewResponse>("kizi")
    expect(view.gen).toBe(1)
    expect(titlesOf(view)).toEqual([`Agent${answers.findIndex(({ code }) => code === 0)}`])
  })
})

describe("an agent that waits", () => {
  it("hears of the change that someone else makes", async () => {
    const host = await makeCanvas()
    const quiet = await host.run("wait", "kizi", "--since", "0", "--timeout", "0.2")
    expect(quiet.code).toBe(1)
    expect(quiet.err).toContain("nothing changed within 0.2")

    const waiting = host.start(["wait", "kizi", "--since", "0"])
    const stream = await host.stream("/__api/sessions/kizi/events?since=0")
    expect(waiting.isRunning()).toBe(true)

    await host.fetch("/__api/sessions/kizi/act", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "add", payload: { title: "ByHand" }, actor: "person" }),
    })
    const change = await stream.find<SSEViewChangeEvent>("view_change")
    stream.close()
    expect(change).toMatchObject({ gen: 1, diff: { fromGen: 0, toGen: 1 } })

    const { code, out } = await waiting.answer
    expect(code).toBe(0)
    expect(out).toStartWith("[gen 1]\n")
    expect(out).toContain("c1 ByHand")
  })

  it("hears at once of what it has missed", async () => {
    const host = await makeCanvas()
    await host.ok("kizi", "add", "title=Early")

    expect(await host.ok("wait", "kizi", "--since", "0")).toContain("c1 Early")
  })
})

describe("a daemon that stops", () => {
  it("ends its streams, and comes back with the next command and every session", async () => {
    const host = await makeCanvas()
    await host.ok("kizi", "add", "title=One")
    await host.ok("kizi", "add", "title=Two")
    const before = (await host.info())!
    const { view } = await host.json<ViewResponse>("kizi")
    const stream = await host.stream("/__api/sessions/kizi/events?since=2")

    await host.shutdown()
    expect(await stream.next()).toBeNull()
    expect(await host.info()).toBeNull()

    // The new daemon has not seen gen 2 either, so asking --since 2 must return the whole view (never "(no changes)"),
    // and the persistent daemon token stays stable across restarts.
    const sameGenAfterRestart = await host.json<ViewResponse>("kizi", "--since", "2")
    const restarted = (await host.info())!
    expect(restarted.pid).not.toBe(before.pid)
    expect(restarted.token).toBe(before.token)
    expect(sameGenAfterRestart).toMatchObject({ gen: 2, full: true })
    expect(sameGenAfterRestart.diff).toBeUndefined()

    const after = await host.json<ViewResponse>("kizi", "--since", "1")
    expect(after).toMatchObject({ gen: 2, full: true })
    expect(after.diff).toBeUndefined()
    expect(after.view).toEqual(view)
    expect(after.text).not.toContain("changes since")

    expect(await host.ok("kizi", "add", "title=Three", "--gen", "2")).toStartWith("[gen 3]")
    expect(await host.json<ViewResponse>("kizi", "--since", "2")).toMatchObject({ full: false })
    expect((await host.json<SessionsResponse>("list")).sessions).toHaveLength(1)
  })
})
