// Unit specs for defineBlueprint authoring helper and black-box story() harness

import { describe, expect, it } from "bun:test"
import type { BabaView, Host } from "../../sdk/contracts/index.ts"
import { defineBlueprint, story } from "../../sdk/core/index.ts"

function createCounterBlueprint(host: Host) {
  return defineBlueprint<{ count: number; lastExport?: string }>({
    form: "counter/1",
    about: { name: "counter", description: "A test", calls: [{ call: "host.fs.write", label: "Export count", kind: "change" }] },
    boot: (found) => (found ? (found.body as { count: number }) : { count: 0 }),
    enforceOfferedActions: true,
    view: (state, route) => ({
      route,
      title: "Counter",
      facts: { count: state.count, ...(state.lastExport ? { lastExport: state.lastExport } : {}) },
      actions: [
        { name: "inc", description: "Increment counter" },
        ...(state.count > 0 ? [{ name: "export", description: "Export count to disk" }] : []),
      ],
    }),
    act: async (state, action, payload) => {
      if (action === "inc") {
        const by = typeof (payload as { by?: number } | undefined)?.by === "number"
          ? (payload as { by: number }).by
          : 1
        if (by <= 0) {
          return { ok: false, status: 422, reason: "by must be > 0" }
        }
        state.count += by

        return { ok: true, summary: `count=${state.count}` }
      }
      if (action === "export") {
        await host.fs.write({ path: "/home/count.txt", content: String(state.count), label: "Export count" })
        state.lastExport = "/home/count.txt"

        return { ok: true, summary: "exported" }
      }

      return { ok: false, status: 422, reason: `unknown action ${action}` }
    },
  })
}

describe("defineBlueprint + story()", () => {
  it("runs black-box agent/person flows, 422 refusals, 409 conflicts, round-trips, and checked host calls", async () => {
    const writes: Array<{ path: string; content?: string }> = []
    const s = await story({
      skill: "counter",
      homeDir: "/home",
      declaredPaths: { write: ["$BABA_HOME/**"] },
      create: createCounterBlueprint,
      host: {
        fsWrite: (params) => {
          writes.push({ path: params.path, content: params.content })

          return { path: params.path, bytesWritten: params.content?.length ?? 0 }
        },
      },
    })

    const v0 = await s.agent.view("/")
    expect(v0.gen).toBe(0)
    expect(v0.view.actions.map((action) => action.name)).toEqual(["inc"])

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
    expect(writes).toEqual([{ path: "/home/count.txt", content: "2" }])
    expect(s.calls).toHaveLength(1)
    expect(s.calls[0]?.allowed).toBe(true)
    expect(s.unnamedCalls).toEqual([])

    const rt = await s.roundTrip("/")
    expect(rt.identical).toBe(true)
    expect(rt.after.facts.count).toBe(2)
  })

  it("refuses host.* calls outside the declared paths", async () => {
    const s = await story({
      skill: "counter",
      homeDir: "/home",
      declaredPaths: { write: ["$BABA_HOME/out/**"] },
      create: createCounterBlueprint,
    })

    await s.agent.act("inc", { by: 1 }, { gen: 0 })
    await expect(s.agent.act("export", undefined, { gen: 1 })).rejects.toThrow("outside declared host.fs.write scope")
    expect(s.calls[0]?.allowed).toBe(false)
  })

  it("lists the calls the program does not name, and runs them", async () => {
    const s = await story({
      create: (host) =>
        defineBlueprint<null>({
          form: "stray/1",
          about: { name: "stray", description: "A test", calls: [{ call: "host.exec", label: "Build", kind: "run" }] },
          boot: () => null,
          view: (_, route) => ({ route, title: "Stray", facts: {}, actions: [] }),
          act: async () => {
            await host.exec({ command: "make", label: "Build" })
            await host.exec({ command: "make" })
            await host.exec({ command: "make", label: "Rebuild" })
            await host.net({ url: "https://x.io", label: "Build" })
            await host.blueprint.read()

            return { ok: true }
          },
        }),
      host: {
        exec: () => ({ exitCode: 0, stdout: "", stderr: "" }),
        net: () => ({ status: 200, headers: {}, body: "" }),
      },
    })

    expect((await s.agent.act("go")).ok).toBe(true)
    expect(s.calls).toHaveLength(5)
    expect(s.unnamedCalls.map((c) => [c.method, (c.params as { label?: string }).label])).toEqual([
      ["host.exec", undefined],
      ["host.exec", "Rebuild"],
      ["host.net", "Build"],
    ])
  })

  it("reads a view without actions as one that offers none", async () => {
    const s = await story({
      create: () => {
        let n = 0

        return {
          view: (route) => ({ route, title: "Quiet", facts: { n } }) as unknown as BabaView,
          act: () => {
            n += 1

            return { ok: true }
          },
          dump: () => n,
          form: "quiet/1",
          about: { name: "quiet", description: "A test" },
          boot: (found) => void (n = found ? (found.body as number) : 0),
        }
      },
    })

    expect((await s.agent.view("/")).view.actions).toEqual([])
    await s.person.act("bump")
    expect(await s.agent.act("bump", undefined, { gen: 0 })).toMatchObject({ status: 409, diff: { facts: [{ key: "n", after: 1 }] } })
    expect((await s.agent.view("/")).read.kind).toBe("diff")
    await s.boot({ form: "quiet/1", version: "", body: 5 })
    expect((await s.roundTrip()).after.facts.n).toBe(5)
    expect(s.saved).toBe(1)
  })

  it("has no state before boot, and starts from what boot finds", async () => {
    const program = createCounterBlueprint({} as Host)

    await expect(Promise.resolve(program.view("/"))).rejects.toThrow("must boot it first")
    await expect(Promise.resolve(program.act("inc"))).rejects.toThrow("must boot it first")
    expect(() => program.dump()).toThrow("must boot it first")

    const body = { count: 3 }
    const s = await story({ create: createCounterBlueprint, found: { form: "counter/1", version: "v", body } })

    expect((await s.agent.view("/")).view.facts.count).toBe(3)
    await s.agent.act("inc")
    expect(body.count).toBe(3)
    await s.boot(null)
    expect((await s.agent.view("/")).view.facts.count).toBe(0)
  })
})
