// The page's connection state as the door's client tells it: a stream that is lost and refused asks the page's address
// again, and the front door's word that the session is asleep tells the page it is asleep, as the stream's event does.
import { createHmac } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { PROOF_PATH } from "../../core/session.ts"
import { changes } from "../../ui/client.ts"
import { poll } from "../support/poll.ts"

/** An EventSource the spec drives: it errors when told, closed as the browser closes one that was refused. */
class Stream {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSED = 2
  static last: Stream | undefined
  readyState = Stream.CONNECTING
  onerror: (() => void) | null = null
  constructor() {
    Stream.last = this
  }
  heard = new Map<string, () => void>()
  addEventListener(name: string, listener: () => void) {
    this.heard.set(name, listener)
  }
  /** The stream says `name`, as the door or a process at the page's address may. */
  say(name: string) {
    this.heard.get(name)?.()
  }
  close() {
    this.readyState = Stream.CLOSED
  }
  fail(closed: boolean) {
    this.readyState = closed ? Stream.CLOSED : Stream.CONNECTING
    this.onerror?.()
  }
}

const saved = { EventSource: globalThis.EventSource, fetch: globalThis.fetch, sessionStorage: globalThis.sessionStorage, location: globalThis.location }

let answer: (url: string) => Response
let reloads: number
let asked: number

beforeEach(() => {
  const kept = new Map<string, string>()

  reloads = 0
  asked = 0
  Object.assign(globalThis, {
    EventSource: Stream,
    fetch: async (url: string) => {
      asked++

      return answer(String(url))
    },
    sessionStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) },
    location: { href: "http://127.0.0.1:8677/chat/", reload: () => void reloads++ },
  })
})

afterEach(() => {
  Object.assign(globalThis, saved)
})

/** The states the page was told, in order, as the shell names them. */
function watch() {
  const told: string[] = []
  const stop = changes(
    () => {},
    (up, asleep) => void told.push(up ? "up" : asleep ? "asleep" : "lost")
  )

  return { told, stop }
}

describe("a page whose runtime went without saying so", () => {
  it("is lost, then asleep once the front door answers 503 asleep", async () => {
    answer = () => Response.json({ error: "chat is asleep", asleep: true }, { status: 503 })

    const { told, stop } = watch()

    Stream.last?.fail(false)
    expect(told).toEqual(["lost"])
    Stream.last?.fail(true)
    await poll(() => told.at(-1)).toBe("asleep")
    expect(reloads).toBe(0)
    stop()
  })

  it("stays lost while nothing answers, or the refusal is not the word asleep", async () => {
    answer = () => Response.json({ error: "did not wake" }, { status: 502 })

    const { told, stop } = watch()

    Stream.last?.fail(true)
    await poll(() => asked).toBe(1)
    await Promise.resolve()
    expect(told).toEqual(["lost"])
    expect(reloads).toBe(0)
    stop()
  })

  it("loads the page again once its address answers", async () => {
    answer = () => new Response("<!DOCTYPE html>", { status: 200 })

    const { told, stop } = watch()

    Stream.last?.fail(true)
    await poll(() => reloads).toBe(1)
    expect(told).toEqual(["lost"])
    stop()
  })
})

describe("a page the front door gave an id and its key", () => {
  const id = "b".repeat(32)
  const key = "a".repeat(64)
  const sign = (url: string) => {
    const asked = new URL(url, "http://127.0.0.1").searchParams

    return asked.get("id") === id ? createHmac("sha256", key).update(asked.get("nonce")!).digest("hex") : "not this page's"
  }
  let removed = 0

  beforeEach(() => {
    removed = 0
    Object.assign(globalThis, { document: { querySelector: () => ({ getAttribute: () => `${id} ${key}`, remove: () => void removed++ }) } })
  })
  afterEach(() => {
    Object.assign(globalThis, { document: undefined })
  })

  it("never loads what its address answers when it cannot prove it is the door's, and is told it is held", async () => {
    answer = (url) => (url.startsWith(PROOF_PATH) ? Response.json({ proof: "a squatter's guess" }) : new Response("<!DOCTYPE html>"))

    let held = 0
    const stop = changes(
      () => {},
      () => {},
      { onHeld: () => void held++ }
    )

    expect(removed).toBe(1)
    Stream.last?.fail(true)
    await poll(() => held).toBe(1)
    expect(reloads).toBe(0)
    stop()
  })

  it("loads again once its address proves itself over the page's nonce", async () => {
    answer = (url) => (url.startsWith(PROOF_PATH) ? Response.json({ proof: sign(url) }) : new Response("<!DOCTYPE html>"))

    let held = 0
    const stop = changes(
      () => {},
      () => {},
      { onHeld: () => void held++ }
    )

    Stream.last?.fail(true)
    await poll(() => reloads).toBe(1)
    expect(held).toBe(0)
    stop()
  })

  // k39: a stream's word to load again is a squatter's as easily as the door's.
  it("never loads again at its stream's word when its address cannot prove it is the door's, and is told it is held", async () => {
    answer = (url) => (url.startsWith(PROOF_PATH) ? Response.json({ proof: "a squatter's guess" }) : new Response("<!DOCTYPE html>"))

    let held = 0
    const stop = changes(
      () => {},
      () => {},
      { onHeld: () => void held++ }
    )

    Stream.last?.say("page")
    await poll(() => held).toBe(1)
    expect(reloads).toBe(0)
    stop()
  })

  it("loads again at its stream's word once its address proves itself over the page's id and nonce", async () => {
    let proofs = 0

    answer = (url) => {
      if (url.startsWith(PROOF_PATH)) proofs++

      return url.startsWith(PROOF_PATH) ? Response.json({ proof: sign(url) }) : new Response("<!DOCTYPE html>")
    }

    const stop = changes(
      () => {},
      () => {}
    )

    Stream.last?.say("page")
    await poll(() => reloads).toBe(1)
    expect(proofs).toBe(1)
    stop()
  })
})

describe("a page told the person's settings changed", () => {
  it("reads them again, whoever wrote the file", () => {
    let reread = 0
    const stop = changes(
      () => {},
      () => {},
      { onSettings: () => void reread++ }
    )

    Stream.last?.say("settings")
    expect(reread).toBe(1)
    stop()
  })
})
