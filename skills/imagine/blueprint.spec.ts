// Specs for imagine: placing and linking, tracked boards shared through blueprint state, and importing board files

import { describe, expect, it } from "bun:test"
import { mockBlueprintState, story, type MockBlueprintState } from "../../sdk/core/index.ts"
import { createImagineBlueprint } from "./blueprint.ts"

function openImagine(blueprint: MockBlueprintState = mockBlueprintState(), files: Readonly<Record<string, string>> = {}) {
  return story({
    skill: "imagine",
    blueprint,
    declaredCapabilities: { "host.fs.read": { paths: ["$BABA_HOME/canvases/**", "$BABA_HOME/.local/canvases/**"] } },
    create: (host) => createImagineBlueprint(host),
    host: {
      fsRead: async ({ path, listDir }) => {
        if (listDir) {
          const entries = Object.keys(files).filter((k) => k.startsWith(`${path}/`)).map((k) => k.slice(path.length + 1))

          if (entries.length === 0) {
            throw new Error(`no such folder: ${path}`)
          }

          return { path, entries }
        }

        return { path, content: files[path] }
      },
    },
  })
}

type Imagine = Awaited<ReturnType<typeof openImagine>>

async function factsOf(s: Imagine, route = "/") {
  return (await s.agent.view(route, { full: true })).snapshot.facts as {
    readonly boards: readonly { readonly key: string; readonly widgets: number }[]
    readonly active: {
      readonly widgets: readonly { readonly title: string; readonly body: string }[]
      readonly layout: { readonly overlaps: readonly unknown[] }
      readonly links: { readonly outgoing: readonly string[] }
    } | null
    readonly problem?: string
    readonly notShared?: readonly string[]
  }
}

async function keysOf(s: Imagine): Promise<string[]> {
  return (await factsOf(s)).boards.map((b) => b.key)
}

const boardFile = (title: string) => JSON.stringify({ title, widgets: [{ id: "a", title: "A", x: 0, y: 0, w: 200, h: 100 }], edges: [] })

describe("imagine", () => {
  it("places widgets, finds and resolves overlaps, links boards, and round-trips", async () => {
    const s = await openImagine()
    const act = async (action: string, payload?: unknown) => expect(await s.person.act(action, payload)).toMatchObject({ ok: true })

    await act("create_board", { source: "tracked", name: "daemon-detail", title: "Inside the daemon" })
    await act("create_board", { source: "local", name: "architecture", title: "System overview" })
    await act("place_near", { id: "host", title: "Host daemon", salience: "foreground", body: "127.0.0.1:7777" })
    await act("place_near", { id: "vm", title: "Runtime", anchor: "host", side: "right", body: "Browser or QuickJS" })
    await act("connect", { from: "host", to: "vm", label: "WebSocket", tone: "accent" })
    await act("link_board", { widget: "host", target: "tracked/daemon-detail" })
    await act("move_widget", { id: "vm", x: 90, y: 90 })

    const collided = (await factsOf(s)).active
    expect(collided?.layout.overlaps.length).toBeGreaterThan(0)
    expect(collided?.links.outgoing).toEqual(["tracked/daemon-detail"])

    await act("resolve_overlaps")
    expect((await factsOf(s)).active?.layout.overlaps).toEqual([])
    expect((await s.roundTrip("/boards/local/architecture")).identical).toBe(true)
  })

  it("edits the board its route names, not the open one", async () => {
    const s = await openImagine()

    await s.person.act("create_board", { name: "one", title: "One" })
    await s.person.act("create_board", { name: "two", title: "Two" })
    await s.person.act("place_near", { title: "Here" }, { route: "/boards/local/one" })
    expect((await factsOf(s, "/boards/local/one")).active?.widgets).toHaveLength(1)
    expect((await factsOf(s, "/boards/local/two")).active?.widgets).toHaveLength(0)
  })

  it("shares tracked boards between babas and keeps local ones apart", async () => {
    const blueprint = mockBlueprintState()
    const a = await openImagine(blueprint)
    const b = await openImagine(blueprint)

    await a.person.act("create_board", { source: "tracked", name: "map", title: "Map" })
    await a.person.act("create_board", { source: "local", name: "draft", title: "Draft" })
    expect(await keysOf(b)).toEqual(["tracked/map"])

    await b.person.act("select_board", { board: "tracked/map" })
    await b.person.act("place_near", { title: "From b" })
    await a.person.act("select_board", { board: "tracked/map" })
    await a.person.act("place_near", { title: "From a" })
    expect((await factsOf(b)).active?.widgets.map((w) => w.title)).toEqual(["From b", "From a"])

    const { widgets, ...map } = (blueprint.current.state as { boards: { map: { widgets: unknown[] } } }).boards.map
    expect(widgets).toHaveLength(2)
    expect(map).toEqual({ edges: [], subtitle: "", title: "Map" } as object as typeof map)
  })

  it("keeps the last good boards and refuses edits while the shared file is broken", async () => {
    const blueprint = mockBlueprintState({ boards: { map: { title: "Map", widgets: [], edges: [] } } })
    const s = await openImagine(blueprint)
    expect(await keysOf(s)).toEqual(["tracked/map"])

    blueprint.break()
    await Promise.resolve()
    expect((await factsOf(s)).problem).toContain("cannot be read")
    expect(await keysOf(s)).toEqual(["tracked/map"])
    expect(await s.person.act("create_board", { source: "tracked", name: "x", title: "X" })).toMatchObject({ ok: false, status: 422 })
    expect(await s.person.act("create_board", { source: "local", name: "x", title: "X" })).toMatchObject({ ok: true })

    blueprint.set({ boards: { fixed: { title: "Fixed", widgets: [], edges: [] } } })
    await Promise.resolve()
    expect((await factsOf(s)).problem).toBeUndefined()
    expect(await keysOf(s)).toEqual(["local/x", "tracked/fixed"])
  })

  it("imports board files, and never replaces a board that is already here", async () => {
    const files = {
      "canvases/map.canvas.json": boardFile("Map"),
      "canvases/taken.canvas.json": boardFile("From the file"),
      "canvases/broken.canvas.json": "{",
      ".local/canvases/draft.canvas.json": JSON.stringify({
        version: 2,
        title: "Draft",
        widgets: [{ id: "a", title: "A", view: { type: "Stack", props: { gap: 6 }, children: [{ type: "Text", props: { content: "Some words." } }] } }],
      }),
    }
    const blueprint = mockBlueprintState({ boards: { taken: { title: "Already here", widgets: [], edges: [] } } })
    const s = await openImagine(blueprint, files)
    const first = await s.person.act("import_boards")

    expect(first).toMatchObject({
      ok: true,
      summary: "added 2 boards (tracked/map, local/draft); kept the present version of tracked/taken; could not read canvases/broken.canvas.json",
    })
    expect(await keysOf(s)).toEqual(["local/draft", "tracked/map", "tracked/taken"])
    expect((await factsOf(s, "/boards/local/draft")).active?.widgets[0]?.body).toBe("Some words.")
    expect((blueprint.current.state as { boards: { taken: { title: string } } }).boards.taken.title).toBe("Already here")
    expect(await s.person.act("import_boards")).toMatchObject({ summary: expect.stringContaining("added 0 boards") })
  })

  it("moves the tracked boards of an older save into blueprint state, and copies those that differ", async () => {
    const old = (slug: string, title: string) => ({ source: "tracked", slug, title, subtitle: "", widgets: [], edges: [] })
    const blueprint = mockBlueprintState({ boards: { both: { title: "The project's", subtitle: "", widgets: [], edges: [] } } })
    const s = await openImagine(blueprint)

    await s.load({ activeBoardKey: null, history: [], boards: { "tracked/mine": old("mine", "Mine"), "tracked/both": old("both", "My version") } })
    expect((await factsOf(s)).notShared).toEqual(["tracked/mine", "tracked/both"])

    expect(await s.person.act("import_boards")).toMatchObject({ ok: true })
    expect(await keysOf(s)).toEqual(["local/both", "tracked/both", "tracked/mine"])
    expect((await factsOf(s)).notShared).toBeUndefined()
    expect(Object.keys((blueprint.current.state as { boards: object }).boards)).toEqual(["both", "mine"])
  })
})
