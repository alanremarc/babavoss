// Integration specs for browser client helper SDK against the Go host daemon (two-phase boot guard, connectSurface, follower bridge)

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { connectSurface, createFollowerBridge, isHeadless, mountWhenInteractive } from "../../sdk/client/index.ts"
import { defineSurface } from "../../sdk/core/index.ts"
import { startGoDaemon, type GoDaemonHandle } from "../support/go-daemon.ts"

const tempDirs: string[] = []
const daemons: GoDaemonHandle[] = []

async function pollUntil(predicate: () => boolean, timeoutMs = 4_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (predicate()) {
      return
    }
    await new Promise((r) => setTimeout(r, 15))
  }
  throw new Error("pollUntil timed out")
}

afterEach(async () => {
  globalThis.__SURFACE_HEADLESS = undefined
  globalThis.__surface = undefined
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("sdk/client helper SDK", () => {
  it("guards Phase 2 UI behind !window.__SURFACE_HEADLESS", async () => {
    let mounted = false
    globalThis.__SURFACE_HEADLESS = true
    expect(isHeadless()).toBe(true)
    expect(await mountWhenInteractive(() => { mounted = true })).toBe(false)
    expect(mounted).toBe(false)

    globalThis.__SURFACE_HEADLESS = false
    expect(isHeadless()).toBe(false)
    expect(await mountWhenInteractive(() => { mounted = true })).toBe(true)
    expect(mounted).toBe(true)
  })

  it("connects browser leader + follower over Go daemon WS RPC and syncs live view updates", async () => {
    const home = await mkdtemp(join(tmpdir(), "surface-cli-home-"))
    const project = await mkdtemp(join(tmpdir(), "surface-cli-proj-"))
    tempDirs.push(home, project)

    const skillDir = join(project, "skills", "counter")
    const distDir = join(skillDir, "dist")
    await mkdir(distDir, { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "counter",
        version: "0.1.0",
        description: "Counter",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const surfaceJs = `window.__surface = { view: (r) => ({ route: r, title: "C", facts: { n: 0 }, handles: [] }), act: () => ({ ok: true }), dump: () => ({ n: 0 }), load: () => {} }\n`
    await writeFile(join(skillDir, "surface.ts"), surfaceJs, "utf8")
    await writeFile(join(distDir, "surface.js"), surfaceJs, "utf8")
    await writeFile(
      join(distDir, "index.html"),
      `<!doctype html><html><head><title>counter</title></head><body><div id="app"></div><script type="module" src="/surface.js"></script></body></html>\n`,
      "utf8",
    )

    const daemon = await startGoDaemon({ home, project })
    daemons.push(daemon)
    const { info } = daemon

    const makeSurface = () =>
      defineSurface<{ n: number }>({
        initial: () => ({ n: 0 }),
        view: (s, route) => ({
          route,
          title: "Counter",
          facts: { n: s.n },
          handles: [{ name: "inc", description: "Increment" }],
        }),
        act: (s, handle) => {
          if (handle !== "inc") {
            return { ok: false, status: 422, reason: "unknown" }
          }
          s.n += 1

          return { ok: true, summary: `n=${s.n}` }
        },
      })

    const getToken = async () => {
      const res = await fetch(`http://127.0.0.1:${info.port}/`, {
        headers: { host: `counter.p-cnt1.localhost:${info.port}` },
      })

      return res.headers.get("x-surface-launch-token")!
    }

    const tok1 = await getToken()
    const tab1 = connectSurface({
      url: `ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(tok1)}&skill=counter&taskId=p-cnt1`,
      role: "browser",
      surface: makeSurface(),
    })

    await pollUntil(() => tab1.role === "leader")

    const tok2 = await getToken()
    const tab2 = connectSurface({
      url: `ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(tok2)}&skill=counter&taskId=p-cnt1`,
      role: "browser",
      surface: makeSurface(),
    })
    const follower = createFollowerBridge(tab2)
    const pushedGens: number[] = []
    follower.onView((ev) => pushedGens.push(ev.gen))

    await pollUntil(() => pushedGens.length >= 1)
    expect(follower.getRole()).toBe("follower")

    // Follower dispatches a gesture; Go daemon routes it to tab1 (leader), saves, and replies
    const actRes = await follower.dispatch("inc")
    expect(actRes.result.ok).toBe(true)
    expect(actRes.gen).toBe(1)
    expect(actRes.view?.facts.n).toBe(1)

    // An asked-for view answers the asker only; the gesture's own push is the last thing listeners hear.
    await pollUntil(() => pushedGens.includes(1))
    const heard = pushedGens.length
    const own = await follower.refresh("/")
    expect(own.view.facts.n).toBe(1)
    expect(pushedGens.length).toBe(heard)

    tab1.close?.()
    tab2.close?.()
  })
})
