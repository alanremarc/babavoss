// Artifact relay contract: one view asks, app windows answer, acts run once and withdrawn calls never run

import { afterEach, describe, expect, it } from "bun:test"
import { createArtifactBridge, type ArtifactConnection, type CallArtifactTool } from "../../sdk/client/artifact.ts"
import { createRelayCall, serveRelay } from "../../sdk/client/artifact-relay.ts"
import { createMemoryRelayDb } from "../support/memory-relay-db.ts"

const stops: (() => void)[] = []
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))

afterEach(() => {
  while (stops.length > 0) {
    stops.pop()!()
  }
})

function serve(db: ReturnType<typeof createMemoryRelayDb>, call: CallArtifactTool): void {
  stops.push(serveRelay({ db, pageId: "imagine", call }))
}

describe("artifact relay", () => {
  it("carries calls and errors, and leaves nothing behind", async () => {
    const db = createMemoryRelayDb()
    serve(db, async (tool, input) => {
      if (tool === "page_act") {
        throw Object.assign(new Error("no such handle"), { code: "tool_error" })
      }

      return { tool, input }
    })
    const call = createRelayCall(db)

    expect(await call("page_view", { route: "/" })).toEqual({ tool: "page_view", input: { route: "/", pageId: "imagine" } })
    expect(call("page_act", { handle: "x" })).rejects.toMatchObject({ code: "tool_error", message: "no such handle" })
    await settle()
    expect(db.docs.size).toBe(0)
  })

  it("answers only for its own page and its own three tools", async () => {
    const db = createMemoryRelayDb()
    const asked: unknown[] = []
    serve(db, async (tool, input) => asked.push([tool, input.pageId]))
    const calls = db.collection("relay/page/calls")
    const input = JSON.stringify({ pageId: "other" })

    await calls.doc("a").set({ tool: "shell", input, expiresAt: Date.now() + 1_000 })
    await calls.doc("b").set({ tool: "page_view", input, expiresAt: Date.now() + 1_000 })
    await settle()
    expect(asked).toEqual([["page_view", "imagine"]])
  })

  it("runs an act once with two app windows open", async () => {
    const db = createMemoryRelayDb()
    let runs = 0
    const act: CallArtifactTool = async () => ({ runs: ++runs })
    serve(db, act)
    serve(db, act)

    expect(await createRelayCall(db)("page_act", { handle: "save" })).toEqual({ runs: 1 })
    await settle()
    expect(runs).toBe(1)
  })

  it("never runs a call whose view gave up, and says the app window is silent", async () => {
    const db = createMemoryRelayDb()
    const call = createRelayCall(db, { patienceMs: { page_act: 10 } })
    expect(call("page_act", { handle: "save" })).rejects.toMatchObject({ code: "relay_silent" })
    await settle(40)
    await db.collection("relay/page/calls").doc("old").set({ tool: "page_act", input: "{}", expiresAt: Date.now() - 90_000 })

    let runs = 0
    serve(db, async () => ++runs)
    await settle()
    expect(runs).toBe(0)
    expect(db.docs.size).toBe(0)
  })

  it("compresses a long answer and refuses one that can't fit", async () => {
    const db = createMemoryRelayDb()
    const long = "board é ".repeat(100_000)
    const noise = Array.from({ length: 60_000 }, () => crypto.randomUUID()).join("")
    serve(db, async (tool) => (tool === "page_view" ? long : noise))
    const call = createRelayCall(db)

    expect(await call("page_view", {})).toBe(long)
    expect(call("page_wait", {})).rejects.toMatchObject({ code: "relay_too_large" })
  })

  it("lets the unchanged bridge follow a page it can only reach through the app window", async () => {
    const db = createMemoryRelayDb()
    const states: ArtifactConnection["state"][] = []
    let gen = 1
    let wake = (): void => {}
    const view = () => ({ gen, seq: gen, view: { facts: { gen }, handles: [] } })
    serve(db, async (tool) => {
      if (tool === "page_wait") {
        await new Promise<void>((resolve) => (wake = resolve))

        return { ...view(), changed: true }
      }
      gen += tool === "page_act" ? 1 : 0

      return { ...view(), result: { ok: true } }
    })
    const bridge = createArtifactBridge({ pageId: "imagine", call: createRelayCall(db), onConnection: (c) => states.push(c.state) })
    stops.push(() => bridge.close(), () => wake())
    const pushed: number[] = []
    bridge.subscribe((event) => pushed.push(event.gen))

    expect((await bridge.view("/")).gen).toBe(1)
    expect((await bridge.act("save")).gen).toBe(2)
    await settle()
    wake()
    await settle()
    gen = 7
    wake()
    await settle()
    expect(pushed.at(-1)).toBe(7)
    expect(states).not.toContain("lost")
  })
})
