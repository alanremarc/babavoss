// Spec for the HUD adapters: bootstrap defaults, API requests with their failures, and the event stream

import { afterEach, describe, expect, it } from "bun:test"
import { parseBootstrap } from "../../hud/adapters/bootstrap.ts"
import { ApiError, HudApiClient } from "../../hud/adapters/http.ts"
import { subscribeGlobalEvents } from "../../hud/adapters/sse.ts"
import type { SSEGlobalEvent } from "../../hud/contracts/index.ts"
import { sessionOf } from "./fixtures.ts"

describe("bootstrap", () => {
  it("keeps what the daemon sent", () => {
    const sent = {
      port: 8080,
      token: "t",
      version: "1.0.0",
      machineName: "box",
      settings: { appearance: "dark", showStrip: false },
      initialWorkdir: "/work/app",
    }

    expect(parseBootstrap(sent)).toEqual(sent as ReturnType<typeof parseBootstrap>)
  })

  it("fills every gap", () => {
    const defaults = {
      version: "dev",
      machineName: "This machine",
      settings: { appearance: "system", showStrip: true },
    } as const

    expect(parseBootstrap(undefined, 4242)).toEqual({ port: 4242, ...defaults })
    expect(parseBootstrap({ port: "x", token: "", settings: { appearance: "pink", showStrip: 1 } })).toEqual({
      port: 7777,
      ...defaults,
    })
  })
})

describe("the API client", () => {
  function clientOf(answer: () => Response, token?: string) {
    const requests: { url: string; init: RequestInit }[] = []
    const client = new HudApiClient(token, async (url, init) => {
      requests.push({ url, init })

      return answer()
    })

    return { client, requests }
  }

  it("sends the token, and leaves empty filters out", async () => {
    const { client, requests } = clientOf(() => Response.json({ events: [] }), "secret")
    await client.auditEvents({ kind: "call", unnamedOnly: true, skill: "", limit: 10 })

    expect(requests[0]?.url).toBe("/__api/audit/events?kind=call&unnamedOnly=true&limit=10")
    expect(new Headers(requests[0]?.init.headers).get("authorization")).toBe("Bearer secret")
  })

  it("sends no token when there is none, and escapes a search", async () => {
    const { client, requests } = clientOf(() => Response.json({ sessions: [] }))
    await client.searchSessions("a & b")

    expect(requests[0]?.url).toBe("/__api/sessions?q=a+%26+b")
    expect(new Headers(requests[0]?.init.headers).has("authorization")).toBe(false)
  })

  it("reloads in one request that answers with the session", async () => {
    const session = sessionOf("kizi")
    const { client, requests } = clientOf(() => Response.json(session))

    expect(await client.reloadSession("id-kizi")).toEqual(session)
    expect(requests.map(({ url, init }) => `${init.method} ${url}`)).toEqual(["POST /__api/sessions/id-kizi/reload"])
  })

  it("fails with the daemon's code and message", async () => {
    const { client } = clientOf(() =>
      Response.json({ ok: false, code: "E_INVALID", message: "No such name" }, { status: 400 })
    )
    const error = await client.renameSession("id-1", "?").catch((reason: unknown) => reason)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: "E_INVALID", status: 400, message: "No such name" })
  })

  it("fails in words when the answer is not the daemon's, and takes an empty one", async () => {
    const page = clientOf(() => new Response("<html>", { status: 502 }))
    expect(page.client.sessions()).rejects.toThrow("status 502")
    const empty = clientOf(() => new Response(null, { status: 204 }))
    expect(empty.client.resetSession("id-1")).resolves.toBeUndefined()
  })
})

describe("the event stream", () => {
  class FakeEventSource extends EventTarget {
    static readonly CLOSED = 2
    static opened: FakeEventSource[] = []
    readonly url: string
    readyState = 0
    constructor(url: string) {
      super()
      this.url = url
      FakeEventSource.opened.push(this)
    }
    close() {
      this.readyState = FakeEventSource.CLOSED
    }
  }
  const original = globalThis.EventSource

  afterEach(() => {
    globalThis.EventSource = original
    FakeEventSource.opened = []
  })

  it("passes on known events by either name, reconnects when refused, and ends", async () => {
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
    const events: SSEGlobalEvent[] = []
    let losses = 0
    const stop = subscribeGlobalEvents("a b", (event) => events.push(event), { onLost: () => losses++ })
    const first = FakeEventSource.opened[0]
    if (!first) throw new Error("no stream was opened")

    expect(first.url).toBe("/__api/events?token=a%20b")
    first.dispatchEvent(new MessageEvent("global", { data: '{"type":"sessions_changed","sessionId":"id-1"}' }))
    first.dispatchEvent(new MessageEvent("message", { data: '{"type":"skills_changed"}' }))
    first.dispatchEvent(new MessageEvent("message", { data: '{"type":"unknown"}' }))
    first.dispatchEvent(new MessageEvent("message", { data: "not json" }))
    expect(events).toEqual([{ type: "sessions_changed", sessionId: "id-1" }, { type: "skills_changed" }])

    // The browser reconnects a broken stream itself.
    first.dispatchEvent(new Event("error"))
    expect(losses).toBe(1)
    first.close()
    first.dispatchEvent(new Event("error"))
    const deadline = Date.now() + 5_000
    while (FakeEventSource.opened.length < 2 && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 10))
    expect(FakeEventSource.opened).toHaveLength(2)

    stop()
    expect(FakeEventSource.opened[1]?.readyState).toBe(FakeEventSource.CLOSED)
  })

  it("tells a return after a loss from the first open, whoever reconnects", async () => {
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource
    const heard: string[] = []
    const stop = subscribeGlobalEvents(undefined, () => {}, {
      onOpen: () => heard.push("open"),
      onReconnect: () => heard.push("reconnect"),
      onLost: () => heard.push("lost"),
    })
    const first = FakeEventSource.opened[0]
    if (!first) throw new Error("no stream was opened")

    first.dispatchEvent(new Event("open"))
    expect(heard).toEqual(["open"])

    // The browser retries, fails once more, and gets through on the same stream.
    for (const type of ["error", "error", "open"]) first.dispatchEvent(new Event(type))
    expect(heard.splice(0)).toEqual(["open", "lost", "lost", "open", "reconnect"])

    // The daemon refuses the stream, so the adapter opens another.
    first.close()
    first.dispatchEvent(new Event("error"))
    const deadline = Date.now() + 5_000
    while (FakeEventSource.opened.length < 2 && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 10))
    FakeEventSource.opened[1]?.dispatchEvent(new Event("open"))
    expect(heard).toEqual(["lost", "open", "reconnect"])
    stop()
  })
})
