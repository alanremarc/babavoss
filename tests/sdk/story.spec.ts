// Unit specs for defineSurface authoring helper and black-box story() harness

import { describe, expect, it } from "bun:test"
import type { HostCapabilityClient } from "../../sdk/contracts/index.ts"
import { defineSurface, story } from "../../sdk/core/index.ts"

function createCounterSurface(host: HostCapabilityClient) {
  return defineSurface<{ count: number; lastExport?: string }>({
    initial: () => ({ count: 0 }),
    enforceOfferedHandles: true,
    view: (state, route) => ({
      route,
      title: "Counter",
      facts: { count: state.count, ...(state.lastExport ? { lastExport: state.lastExport } : {}) },
      handles: [
        { name: "inc", description: "Increment counter" },
        ...(state.count > 0 ? [{ name: "export", description: "Export count to disk" }] : []),
      ],
    }),
    act: async (state, handle, payload) => {
      if (handle === "inc") {
        const by = typeof (payload as { by?: number } | undefined)?.by === "number"
          ? (payload as { by: number }).by
          : 1
        if (by <= 0) {
          return { ok: false, status: 422, reason: "by must be > 0" }
        }
        state.count += by

        return { ok: true, summary: `count=${state.count}` }
      }
      if (handle === "export") {
        await host.fs.write({ path: "/workspace/count.txt", content: String(state.count) })
        state.lastExport = "/workspace/count.txt"

        return { ok: true, summary: "exported" }
      }

      return { ok: false, status: 422, reason: `unknown handle ${handle}` }
    },
  })
}

describe("defineSurface + story()", () => {
  it("runs black-box agent/person flows, 422 refusals, 409 conflicts, round-trips, and capability gating", async () => {
    const writes: Array<{ path: string; content?: string }> = []
    const s = await story({
      skill: "counter",
      workspaceRoot: "/workspace",
      declaredCapabilities: { "host.fs.write": { paths: ["$WORKSPACE/**"] } },
      grantedCapabilities: { "host.fs.write": { paths: ["$WORKSPACE/**"] } },
      create: createCounterSurface,
      host: {
        fsWrite: (params) => {
          writes.push({ path: params.path, content: params.content })

          return { path: params.path, bytesWritten: params.content?.length ?? 0 }
        },
      },
    })

    const v0 = await s.agent.view("/")
    expect(v0.gen).toBe(0)
    expect(v0.snapshot.handles.map((h) => h.name)).toEqual(["inc"])

    const refusedUnoffered = await s.agent.act("export", undefined, { gen: 0 })
    expect(refusedUnoffered).toMatchObject({ ok: false, status: 422, gen: 0 })

    const personStep = await s.person.act("inc", { by: 2 })
    expect(personStep).toMatchObject({ ok: true, status: 200, gen: 1 })

    const staleAgent = await s.agent.act("inc", { by: 1 }, { gen: 0 })
    expect(staleAgent.ok).toBe(false)
    if (!staleAgent.ok && staleAgent.status === 409) {
      expect(staleAgent.expectedGen).toBe(0)
      expect(staleAgent.currentGen).toBe(1)
      expect(staleAgent.diff?.facts).toEqual([{ key: "count", kind: "changed", before: 0, after: 2 }])
    }

    const exported = await s.agent.act("export", undefined, { gen: 1 })
    expect(exported).toMatchObject({ ok: true, status: 200, gen: 2 })
    expect(writes).toEqual([{ path: "/workspace/count.txt", content: "2" }])
    expect(s.syscalls).toHaveLength(1)
    expect(s.syscalls[0]?.decision).toBe("allow")

    const rt = await s.roundTrip("/")
    expect(rt.identical).toBe(true)
    expect(rt.after.facts.count).toBe(2)
  })

  it("denies ungranted host.* syscalls cleanly under strict guardrails", async () => {
    const s = await story({
      skill: "counter",
      workspaceRoot: "/workspace",
      declaredCapabilities: { "host.fs.write": { paths: ["$WORKSPACE/**"] } },
      guardrails: "strict",
      create: createCounterSurface,
    })

    await s.agent.act("inc", { by: 1 }, { gen: 0 })
    await expect(s.agent.act("export", undefined, { gen: 1 })).rejects.toThrow("no approved permission grant")
    expect(s.syscalls[0]?.decision).toBe("deny")
  })
})
