// Specs of a canvas: what an agent reads and may do, where cards land, and that its text and its view say the same

import { describe, expect, it } from "bun:test"
import { canvasFacts, CARD_WIDTH } from "./facts.ts"
import type { CanvasFacts } from "./facts.ts"
import { createCanvasProgram } from "./program.ts"

/** A booted canvas with shorthands. It stays behind the program contract: no spec looks at the state but through it. */
async function canvas(found: BabavossFound | null = null) {
  const program = createCanvasProgram()

  await program.boot(found)

  const view = async (route = "/"): Promise<SessionView> => program.view(route)
  const parts = async (route = "/"): Promise<readonly TextPart[]> => program.text!(await view(route))
  const act = async (action: string, payload?: unknown, route?: string): Promise<ActResult> =>
    program.act(action, payload, route === undefined ? undefined : { route })

  return {
    program,
    view,
    parts,
    act,
    facts: async (): Promise<CanvasFacts> => canvasFacts((await view()).facts),
    names: async (route = "/"): Promise<string[]> => (await view(route)).actions.map((action) => action.name),
    /** The text of a route as an agent reads it, with only the names of the actions. */
    read: async (route = "/"): Promise<string> =>
      (await parts(route))
        .map((part) => [part.text, ...(part.actions ?? []).map((name) => `  - ${name}`)].join("\n"))
        .join("\n\n"),
    /** The state as it comes back from the database. */
    saved: async (): Promise<unknown> => JSON.parse(JSON.stringify(await program.dump())),
  }
}

/** A canvas with a question, a group of three, a card on its own, and two links. */
async function drafted() {
  const a = await canvas()

  for (const [action, payload] of [
    ["about", { text: "How are the two sides of a session made?" }],
    ["add", { title: "One view, two tellings", text: "The program says once what is true and what can be done." }],
    ["add", { title: "text(view)", text: "Ordered parts, each with its actions.", near: "c1" }],
    ["add", { title: "The screen", near: "c1", side: "below" }],
    ["add", { title: "Sessions" }],
    ["link", { from: "c1", to: "c2", label: "so" }],
    ["link", { from: "c4", to: "c2" }],
  ] as const) {
    expect(await a.act(action, payload)).toMatchObject({ ok: true })
  }

  return a
}

const found = (state: unknown, schema = "canvas/1"): BabavossFound => ({ schema, hash: "0".repeat(40), state })

const refused = (reason: string): ActResult => ({ ok: false, status: 422, reason })

describe("canvas: what it declares", () => {
  it("names its schema and where it comes from, and makes no host calls", () => {
    const { schemas, about } = createCanvasProgram()

    expect(schemas).toEqual(["canvas/1"])
    expect(about).toMatchObject({ name: "canvas", source: "github:alanremarc/babavoss/examples/canvas" })
    expect(about.paths).toBeUndefined()
    expect(about.calls).toBeUndefined()
  })
})

describe("canvas: boot and dump", () => {
  it("starts empty from null, also after it held something", async () => {
    const a = await drafted()

    await a.program.boot(null)
    expect(await a.saved()).toEqual({ about: "", cards: [], links: [], nextCard: 1 })
  })

  it("shows the same after a dump and a new boot", async () => {
    const a = await drafted()
    const b = await canvas(found(await a.saved()))

    for (const route of ["/", "/card/c1", "/card/c9"]) {
      expect(await b.view(route)).toEqual(await a.view(route))
      expect(await b.parts(route)).toEqual(await a.parts(route))
    }
    expect(await b.saved()).toEqual(await a.saved())
    expect(await b.act("add", { title: "Next" })).toMatchObject({ ok: true, summary: "added c5 as a new group" })
  })

  it("refuses another schema by its name", async () => {
    const state = await (await drafted()).saved()

    await expect(canvas(found(state, "canvas/2"))).rejects.toThrow(
      "this canvas reads canvas/1, and the saved state is canvas/2"
    )
  })

  it("refuses a corrupt state and names everything wrong with it", async () => {
    await expect(canvas(found(null))).rejects.toThrow(
      "this state is not a canvas: about is not text; cards is not a list; links is not a list"
    )

    const card = { id: "c1", title: "One", text: "", x: 0, y: 0 }

    await expect(
      canvas(
        found({
          about: "",
          cards: [card, card, { ...card, id: "c2", x: "left" }],
          links: [{ from: "c1", to: "c7", label: "" }],
          nextCard: 1,
        })
      )
    ).rejects.toThrow(
      "this state is not a canvas: cards[2] is no card; links[0] is no link between two cards; two cards have one id; nextCard is not above every card's number"
    )
  })

  it("keeps what it had when a boot is refused", async () => {
    const a = await drafted()
    const before = await a.saved()

    expect(() => a.program.boot(found({ cards: "none" }))).toThrow()
    expect(await a.saved()).toEqual(before)
  })
})

describe("canvas: one view, told in words", () => {
  it("tells an agent what an empty canvas is for and how to begin", async () => {
    const a = await canvas()

    expect((await a.view()).title).toBe("A canvas without a question")
    expect(await a.read()).toMatchInlineSnapshot(`
      "This canvas has no question yet. Ask the person what it should explore, then say it.
        - about

      You and the person think here in space, on one canvas.
      - A card holds one idea. Give it a title that can stand alone.
      - Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.
      - A link says how one card bears on another: so, because, but, example of.
      - Where the person put a card is part of what they mean. Move, rewrite or remove their cards only when they ask.
        - add

      There is no card yet."
    `)
  })

  it("tells the cards by group, each with its first words and its links", async () => {
    const a = await drafted()

    expect((await a.view()).title).toBe("How are the two sides of a session made?")
    expect(await a.read()).toMatchInlineSnapshot(`
      "This canvas explores: How are the two sides of a session made?
        - about

      You and the person think here in space, on one canvas.
      - A card holds one idea. Give it a title that can stand alone.
      - Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.
      - A link says how one card bears on another: so, because, but, example of.
      - Where the person put a card is part of what they mean. Move, rewrite or remove their cards only when they ask.
        - add

      A group of 3, row by row: c1 c2 / c3

      c1 One view, two tellings
         The program says once what is true and what can be done.
         → c2 (so)

      c2 text(view)
         Ordered parts, each with its actions.
         ← c1 (so) · ← c4

      c3 The screen

      On its own: c4

      c4 Sessions
         → c2

      To change what is there:
        - write
        - move
        - remove
        - link
        - unlink
        - clear"
    `)
  })

  it("changes only the parts a move is about", async () => {
    const a = await drafted()
    const before = new Map((await a.parts()).map((part) => [part.key, part.text]))

    expect(await a.act("move", { id: "c4", near: "c2", side: "below" })).toMatchObject({
      ok: true,
      summary: "moved c4 below c2",
    })

    const after = await a.parts()

    expect(after.filter((part) => before.get(part.key) !== part.text)).toEqual([
      { key: "group c1", text: "A group of 4, row by row: c1 c2 / c3 c4" },
    ])
    expect([...before.keys()].filter((key) => !after.some((part) => part.key === key))).toEqual(["alone"])
  })

  it("tells one card whole at its own route", async () => {
    const a = await drafted()
    const long = "word ".repeat(60).trim()

    await a.act("write", { id: "c3", text: long })
    expect(await a.read()).toContain("… (all of it: /card/c3)")
    expect(await a.read("/card/c3")).toContain(long)
    expect((await a.view("/card/c2")).links).toEqual(["/"])
    expect(await a.read("/card/c2")).toMatchInlineSnapshot(`
      "c2 text(view)
      Ordered parts, each with its actions.

      It stands in a group of 3, row by row: c1 c2 / c3
      Its place: x 300, y 0.

      ← c1 One view, two tellings (so)
      ← c4 Sessions

      To change it, use id=c2:
        - write
        - move
        - remove
        - link
        - unlink"
    `)
  })

  it("says so when a card is not there, and offers nothing", async () => {
    const a = await drafted()

    expect(await a.read("/card/c9")).toBe("There is no card at /card/c9. The map of the cards is at /")
    expect(await a.view("/card/c9")).toMatchObject({ actions: [], links: ["/"] })
  })

  it("places every offered action once, under keys that differ, and names every card", async () => {
    for (const a of [await canvas(), await drafted()]) {
      for (const route of ["/", "/card/c1", "/card/c4"]) {
        const parts = await a.parts(route)
        const offered = await a.names(route)
        const placed = parts.flatMap((part) => part.actions ?? []).filter((name) => offered.includes(name))

        expect(placed.toSorted()).toEqual(offered.toSorted())
        expect(new Set(parts.map((part) => part.key)).size).toBe(parts.length)
      }
      const words = await a.read()

      for (const card of (await a.facts()).cards) {
        expect(words).toContain(`${card.id} ${card.title}`)
      }
    }
  })

  it("changes nothing by being viewed", async () => {
    const a = await drafted()
    const before = await a.saved()

    await a.read()
    await a.read("/card/c1")
    expect(await a.saved()).toEqual(before)
  })
})

describe("canvas: actions", () => {
  it("offers only what can succeed", async () => {
    const a = await canvas()

    expect(await a.names()).toEqual(["about", "add"])
    expect(await a.act("write", { id: "c1", text: "x" })).toEqual(
      refused('"write" cannot be done now. What can: about, add')
    )
    await a.act("add", { title: "First" })
    expect(await a.names()).toEqual(["about", "add", "write", "move", "remove", "clear"])
    await a.act("add", { title: "Second", near: "c1" })
    expect(await a.names()).toEqual(["about", "add", "write", "move", "remove", "link", "clear"])
    await a.act("link", { from: "c1", to: "c2" })
    expect(await a.names()).toContain("unlink")
    expect(await a.names("/card/c1")).toEqual(["write", "move", "remove", "link", "unlink"])
  })

  it("takes at a route only what that route offers", async () => {
    const a = await drafted()
    const before = await a.saved()

    for (const [action, payload] of [
      ["about", { text: "x" }],
      ["add", { title: "x" }],
      ["clear", {}],
    ] as const) {
      expect(await a.act(action, payload, "/card/c1")).toEqual(
        refused(`"${action}" cannot be done at /card/c1. What can: write, move, remove, link, unlink`)
      )
    }
    for (const [action, payload] of [
      ["write", { id: "c1", text: "x" }],
      ["add", { title: "x" }],
    ] as const) {
      expect(await a.act(action, payload, "/card/c999")).toEqual(
        refused(`"${action}" cannot be done at /card/c999. What can: nothing, the map of the cards is at /`)
      )
    }
    expect(await a.saved()).toEqual(before)

    expect(await a.act("write", { id: "c1", text: "x" }, "/card/c1")).toMatchObject({ ok: true })
    expect(await a.act("about", { text: "x" }, "/")).toMatchObject({ ok: true })
  })

  it("stops offering add when the canvas is full", async () => {
    const a = await canvas()

    for (let i = 0; i < 200; i += 1) {
      await a.act("add", { title: `Card ${i}`, x: i * 400, y: 0 })
    }
    expect(await a.names()).not.toContain("add")
    expect(await a.act("add", { title: "One more" })).toMatchObject({ ok: false, status: 422 })
  })

  it("names every gap in one refusal, and changes nothing", async () => {
    const a = await drafted()
    const before = await a.saved()

    for (const [action, payload, reason] of [
      [
        "add",
        { title: "", side: "up", x: "1" },
        "add: title= is empty; x= and y= go together; side=up is not one of right, below, left, above; side= needs near=",
      ],
      [
        "add",
        { titel: "x", text: { a: 1 } },
        "add: titel= is no param of add (title, text, near, side, x, y); title= is missing; text= is not plain text",
      ],
      [
        "add",
        { title: "x", near: "c1", x: "a", y: 1e300 },
        "add: x=a is not a number; y=1e+300 is too far away: at most 100000 either way; give near= or x= and y=, not both",
      ],
      ["about", undefined, "about: text= is missing"],
      ["write", { id: "c1", title: "t".repeat(81) }, "write: title= has 81 characters, and at most 80 fit"],
      ["write", {}, "write: id= is missing (a card's id: c1, c2, c3, c4); give title=, text=, or both"],
      ["move", { id: "c7" }, "move: id=c7 is no card (c1, c2, c3, c4); say where: near= (with side=) or x= and y="],
      ["move", { id: "c1", near: "c1" }, "move: a card cannot stand near itself"],
      ["remove", { id: "c0" }, "remove: id=c0 is no card (c1, c2, c3, c4)"],
      ["link", { from: "c1", to: "c1" }, "link: a card cannot link to itself"],
      ["link", { to: "c8" }, "link: from= is missing (a card's id: c1, c2, c3, c4); to=c8 is no card (c1, c2, c3, c4)"],
      ["unlink", { from: "c2", to: "c1" }, "unlink: there is no link from c2 to c1 (c2 links to: nothing)"],
      ["clear", { id: "c1" }, "clear: id= is no param of clear (it takes none)"],
    ] as const) {
      expect(await a.act(action, payload)).toEqual(refused(reason))
    }
    expect(await a.saved()).toEqual(before)
  })

  it("takes params as a command line sends them", async () => {
    const a = await canvas()

    expect(await a.act("add", { title: 2024, x: "41", y: "-9" })).toMatchObject({ ok: true })
    expect((await a.facts()).cards).toEqual([{ id: "c1", title: "2024", text: "", x: 40, y: 0, h: 44 }])
  })

  it("puts a card beside another without covering any, and keeps a new group apart", async () => {
    const a = await canvas()

    await a.act("add", { title: "Anchor", text: "One line." })
    await a.act("add", { title: "Right", near: "c1" })
    await a.act("add", { title: "Right again", near: "c1" })
    await a.act("add", { title: "Below", near: "c1", side: "below" })
    await a.act("add", { title: "Elsewhere" })

    const facts = await a.facts()
    const at = (id: string) => facts.cards.find((card) => card.id === id)!

    expect(at("c2")).toMatchObject({ x: at("c1").x + CARD_WIDTH + 60, y: at("c1").y })
    expect(at("c3").x).toBe(at("c2").x)
    expect(at("c3").y).toBeGreaterThanOrEqual(at("c2").y + at("c2").h + 20)
    expect(at("c4")).toMatchObject({ x: at("c1").x, y: 140 })
    expect(facts.groups).toEqual([["c1", "c2", "c3", "c4"], ["c5"]])

    // New groups stand in rows, away from every card, and the canvas grows wider than tall.
    await a.act("add", { title: "A third group" })
    await a.act("add", { title: "A fourth group" })
    const grown = await a.facts()

    expect(grown.groups).toHaveLength(4)
    expect(grown.cards.find((card) => card.id === "c5")).toMatchObject({ x: 0, y: 400 })
    expect(grown.cards.find((card) => card.id === "c6")).toMatchObject({ x: 440, y: 400 })
    expect(grown.cards.find((card) => card.id === "c7")).toMatchObject({ x: 740, y: 0 })
  })

  it("groups cards by where they stand", async () => {
    const a = await drafted()

    expect((await a.facts()).groups).toEqual([["c1", "c2", "c3"], ["c4"]])
    await a.act("move", { id: "c2", x: 4000, y: 0 })
    expect((await a.facts()).groups).toHaveLength(3)
    await a.act("move", { id: "c2", near: "c4", side: "left" })
    expect((await a.facts()).groups).toEqual([
      ["c1", "c3"],
      ["c2", "c4"],
    ])
  })

  it("edits a card, and a link's label in place", async () => {
    const a = await drafted()

    await a.act("write", { id: "c1", title: "Renamed" })
    await a.act("write", { id: "c2", text: "" })
    expect(await a.act("link", { from: "c1", to: "c2", label: "because" })).toMatchObject({
      ok: true,
      summary: "c1 → c2 (because)",
    })

    const facts = await a.facts()

    expect(facts.cards.find((card) => card.id === "c1")).toMatchObject({
      title: "Renamed",
      text: "The program says once what is true and what can be done.",
    })
    expect(facts.cards.find((card) => card.id === "c2")).toMatchObject({ title: "text(view)", text: "", h: 44 })
    expect(facts.links).toEqual([
      { from: "c1", to: "c2", label: "because" },
      { from: "c4", to: "c2", label: "" },
    ])
    await a.act("unlink", { from: "c1", to: "c2" })
    expect((await a.facts()).links).toEqual([{ from: "c4", to: "c2", label: "" }])
  })

  it("removes a card with its links, and never gives its id to another", async () => {
    const a = await drafted()

    expect(await a.act("remove", { id: "c2" })).toMatchObject({ ok: true, summary: "removed c2 and 2 of its links" })
    await a.act("add", { title: "Later" })

    const facts = await a.facts()

    expect(facts.links).toEqual([])
    expect(facts.cards.map((card) => card.id).toSorted()).toEqual(["c1", "c3", "c4", "c5"])
  })

  it("clears the cards and links, and keeps the question and the count of ids", async () => {
    const a = await drafted()

    expect(await a.act("clear")).toMatchObject({ ok: true, summary: "removed every card and link" })
    expect(await a.saved()).toEqual({
      about: "How are the two sides of a session made?",
      cards: [],
      links: [],
      nextCard: 5,
    })
  })
})
