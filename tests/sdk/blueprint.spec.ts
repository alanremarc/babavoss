// Unit specs for blueprint state in story(): one value shared by every baba of a skill in a home

import { describe, expect, it } from "bun:test"
import type { Host } from "../../sdk/contracts/index.ts"
import { defineBlueprint, mockBlueprintState, story } from "../../sdk/core/index.ts"

interface Shared {
  readonly names: readonly string[]
}

function createNames(host: Host) {
  let known: { shared: Shared; version: string } | undefined

  const read = async () => {
    const { state, version } = await host.blueprint.read<Shared>()
    known = { shared: state ?? { names: [] }, version }

    return known
  }

  return defineBlueprint<Record<string, never>>({
    form: "names/1",
    about: { name: "names", description: "A test" },
    boot: () => ({}),
    view: async (_state, route) => ({
      route,
      title: "Names",
      facts: { names: (await read()).shared.names.join(",") },
      actions: [{ name: "add", description: "Add a name" }],
    }),
    act: async (_state, _action, payload) => {
      const { name, stale } = payload as { name: string; stale?: boolean }
      const from = stale && known ? known : await read()
      try {
        await host.blueprint.write({ state: { names: [...from.shared.names, name] }, version: from.version })
      } catch (err) {
        return { ok: false, status: 422, reason: (err as { shape: { code: string } }).shape.code }
      }

      return { ok: true, summary: `added ${name}` }
    },
  })
}

describe("blueprint state in story()", () => {
  it("is shared by two babas, and refuses a write made from an old version", async () => {
    const blueprint = mockBlueprintState()
    const a = await story({ skill: "names", blueprint, create: createNames })
    const b = await story({ skill: "names", blueprint, create: createNames })

    await b.agent.view("/")
    expect(await a.agent.act("add", { name: "ada" }, { gen: 0 })).toMatchObject({ ok: true })
    expect(await b.agent.act("add", { name: "bob", stale: true }, { gen: 0 })).toMatchObject({ ok: false, reason: "E_STALE" })
    expect(await b.agent.act("add", { name: "bob" }, { gen: 0 })).toMatchObject({ ok: true })
    expect((await a.agent.view("/")).view.facts.names).toBe("ada,bob")
    expect(a.calls.every((call) => call.allowed)).toBe(true)
  })

  it("tells a watcher of an edit made outside, and refuses to write over a broken file", async () => {
    const blueprint = mockBlueprintState({ names: ["ada"] })
    const heard: string[] = []
    const client = blueprint.client(() => {})
    const watch = await client.watch(({ version }) => heard.push(version))

    blueprint.set({ names: ["eve"] })
    await Promise.resolve()
    expect(heard).toEqual([blueprint.current.version])

    blueprint.break()
    await expect(client.read()).rejects.toMatchObject({ shape: { code: "E_BROKEN_STATE" } })
    await expect(client.write({ state: { names: [] }, version: "" })).rejects.toMatchObject({ shape: { code: "E_BROKEN_STATE" } })
    await watch.close()
  })
})
