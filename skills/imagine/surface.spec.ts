// Black-box story() spec for the imagine skill: boards, place_near, collision audit/resolve, nested links, file sync, and round-trip

import { describe, expect, it } from "bun:test"
import { story } from "../../sdk/core/index.ts"
import { createImagineSurface } from "./surface.ts"

describe("imagine skill (black-box story)", () => {
  it("places widgets semantically, audits & resolves overlaps, links nested boards, syncs files, and round-trips", async () => {
    const files = new Map<string, string>()
    const s = await story({
      skill: "imagine",
      declaredCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/canvases/**", "$WORKSPACE/.local/canvases/**"] },
        "host.fs.write": { paths: ["$WORKSPACE/canvases/**", "$WORKSPACE/.local/canvases/**"] },
      },
      grantedCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/canvases/**", "$WORKSPACE/.local/canvases/**"] },
        "host.fs.write": { paths: ["$WORKSPACE/canvases/**", "$WORKSPACE/.local/canvases/**"] },
      },
      create: (host) => createImagineSurface(host),
      host: {
        fsRead: async ({ path, listDir }) => {
          if (listDir) {
            const prefix = `${path}/`
            const entries = [...files.keys()]
              .filter((k) => k.startsWith(prefix))
              .map((k) => k.slice(prefix.length))

            return { path, entries }
          }
          const content = files.get(path)

          if (content === undefined) {
            throw new Error(`not found: ${path}`)
          }

          return { path, content }
        },
        fsWrite: async ({ path, content }) => {
          files.set(path, content ?? "")

          return { path, bytesWritten: (content ?? "").length }
        },
      },
    })

    const { agent } = s

    // Create child board first, then parent architecture board
    expect((await agent.act("create_board", { source: "tracked", name: "daemon-detail", title: "Host Daemon Internals" }, { gen: 0 })).ok).toBe(true)
    expect((await agent.act("create_board", { source: "local", name: "architecture", title: "System Overview" }, { gen: 1 })).ok).toBe(true)

    // Place widgets via relative topology
    expect((await agent.act("place_near", { id: "host", title: "Host Daemon", salience: "foreground", body: "127.0.0.1:7777" }, { gen: 2 })).ok).toBe(true)
    expect((await agent.act("place_near", { id: "vm", title: "Skill VM", anchor: "host", side: "right", body: "Browser or Lightpanda" }, { gen: 3 })).ok).toBe(true)
    expect((await agent.act("connect", { from: "host", to: "vm", label: "WS RPC", tone: "accent" }, { gen: 4 })).ok).toBe(true)
    expect((await agent.act("link_board", { widget: "host", target: "tracked/daemon-detail" }, { gen: 5 })).ok).toBe(true)

    // Force an overlap, verify layout.overlaps detects it, then resolve_overlaps clears it
    expect((await agent.act("move_widget", { id: "vm", x: 90, y: 90 }, { gen: 6 })).ok).toBe(true)
    const collided = await agent.view("/boards/local/architecture", { full: true })
    const activeCollided = collided.snapshot.facts.active as { layout: { overlaps: unknown[] }; links: { outgoing: string[] } }
    expect(activeCollided.layout.overlaps.length).toBeGreaterThan(0)
    expect(activeCollided.links.outgoing).toEqual(["tracked/daemon-detail"])

    expect((await agent.act("resolve_overlaps", undefined, { gen: 7 })).ok).toBe(true)
    const resolved = await agent.view("/boards/local/architecture", { full: true })
    const activeResolved = resolved.snapshot.facts.active as { layout: { overlaps: unknown[] } }
    expect(activeResolved.layout.overlaps.length).toBe(0)

    // Save to workspace and verify round-trip
    expect((await agent.act("save_board", undefined, { gen: 8 })).ok).toBe(true)
    expect(files.has(".local/canvases/architecture.canvas.json")).toBe(true)

    const trip = await s.roundTrip("/boards/local/architecture")
    expect(trip.identical).toBe(true)
  })
})
