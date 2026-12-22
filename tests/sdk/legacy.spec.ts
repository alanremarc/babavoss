// Unit specs for the names skills used before babas: surfaces, tasks and handles

import { afterEach, describe, expect, it } from "bun:test"
import { connectSurface, getSurfaceView, getTaskId, registerSurface } from "../../sdk/client/index.ts"
import type { SurfaceGlobal, ViewSnapshot } from "../../sdk/contracts/index.ts"
import { defineSurface, story } from "../../sdk/core/index.ts"

function createCounter(): SurfaceGlobal {
  return defineSurface<{ count: number }>({
    initial: () => ({ count: 0 }),
    enforceOfferedHandles: true,
    view: (state, route): ViewSnapshot => ({
      route,
      title: "Counter",
      facts: { count: state.count },
      handles: state.count === 0 ? [{ name: "inc", description: "Add one" }] : [],
    }),
    act: (state) => {
      state.count += 1

      return { ok: true, summary: `count=${state.count}` }
    },
  })
}

describe("names from before babas", () => {
  afterEach(() => {
    for (const name of ["__baba", "__BABA_ID", "__babaHost", "__babaBridge"]) {
      delete (globalThis as Record<string, unknown>)[name]
    }
  })

  it("runs a surface whose views return handles, and reports them under both names", async () => {
    const s = await story({ skill: "counter", workspaceRoot: "/home", create: createCounter })
    const before = await s.agent.view("/")

    expect(before.snapshot.handles.map((h) => h.name)).toEqual(["inc"])
    expect(before.snapshot.actions).toEqual([...before.snapshot.handles])
    expect(await s.agent.act("inc", undefined, { gen: 0 })).toMatchObject({ ok: true, gen: 1 })
    expect(await s.agent.act("inc", undefined, { gen: 1 })).toMatchObject({ ok: false, status: 422 })
    expect((await s.roundTrip("/")).identical).toBe(true)
  })

  it("gives a page's bridge the old names, and handles on every view", async () => {
    const view = { route: "/", title: "Counter", facts: {}, actions: [{ name: "inc", description: "Add one" }] }
    let push = (_event: unknown): void => {}
    Object.assign(globalThis, {
      __BABA_ID: "counter-1",
      __babaHost: {},
      __babaBridge: {
        role: "leader",
        gen: 3,
        view: async () => ({ gen: 3, view: { ...view } }),
        act: async () => ({ gen: 4, result: { ok: true }, view: { ...view } }),
        subscribe: (listener: typeof push) => {
          push = listener

          return () => {}
        },
        onRoleChange: () => () => {},
        stealLease: () => {},
      },
    })
    const bridge = connectSurface({ surface: createCounter() })
    const seen: string[] = []
    bridge.subscribe((event) => seen.push(...event.view.handles.map((h) => h.name)))
    push({ gen: 4, view: { ...view } })

    expect(seen).toEqual(["inc"])
    expect((await bridge.view("/")).view.handles).toEqual(view.actions)
    expect((await bridge.act("inc")).view?.handles).toEqual(view.actions)
    expect(getTaskId()).toBe("counter-1")
  })

  it("registers a surface as the page's program", () => {
    const surface = registerSurface(createCounter())

    expect((globalThis as { __baba?: unknown }).__baba).toBe(surface)
    expect(getSurfaceView()).toBe("ui")
  })
})
