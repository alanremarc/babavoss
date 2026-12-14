// The page's connection state as the door's client tells it: a stream that is lost and refused asks the page's address
// again, and the front door's word that the session is asleep tells the page it is asleep, as the stream's event does.
import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { changes } from "../../framework/ui/client.ts"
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
  addEventListener() {}
  close() {
    this.readyState = Stream.CLOSED
  }
  fail(closed: boolean) {
    this.readyState = closed ? Stream.CLOSED : Stream.CONNECTING
    this.onerror?.()
  }
}

const saved = { EventSource: globalThis.EventSource, fetch: globalThis.fetch, sessionStorage: globalThis.sessionStorage, location: globalThis.location }

let answer: () => Response
let reloads: number
let asked: number

beforeEach(() => {
  const kept = new Map<string, string>()

  reloads = 0
  asked = 0
  Object.assign(globalThis, {
    EventSource: Stream,
    fetch: async () => {
      asked++

      return answer()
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
