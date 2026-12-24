// The firmware of a canvas: cards placed in space, the links between them, and the groups that follow from where they stand

import { defineFirmware, registerBaba } from "babavoss/core"
import type { ActionDescriptor, ActResult, BabaFirmware, BabaView, Found } from "babavoss/contracts"
import { CARD_WIDTH, rowsOf, SIDES, type CanvasFacts, type CardFact, type Side } from "./facts.ts"
import { tellCanvas } from "./text.ts"

interface Card {
  id: string
  title: string
  text: string
  x: number
  y: number
}

interface Link {
  from: string
  to: string
  label: string
}

interface CanvasState {
  about: string
  cards: Card[]
  links: Link[]
  /** The number the next card gets. An id is never used twice, so a note about `c3` stays about that card. */
  nextCard: number
}

const MAX_ABOUT = 200
const MAX_TITLE = 80
const MAX_TEXT = 2000
const MAX_LABEL = 40
const MAX_CARDS = 200

/** Positions lie on this grid. */
const GRID = 20
/** How far apart the firmware puts two cards of one group. */
const GAP = 60
/** Two cards no further apart than this stand close: they are in one group. */
const CLOSE = 80
/** How far from everything else a new group starts. */
const APART = 200
/** How much wider than tall the canvas should grow. */
const WIDER = 1.6

const HEAD = 44
const LINE = 18
const FOOT = 12
const CHARS_PER_LINE = 34
const MAX_LINES = 6

/** The height of a card: its title, then up to six lines of its text. */
function heightOf(text: string): number {
  if (text === "") {
    return HEAD
  }
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0)

  return HEAD + Math.min(lines, MAX_LINES) * LINE + FOOT
}

function factOf(card: Card): CardFact {
  return { ...card, h: heightOf(card.text) }
}

interface Box {
  readonly x: number
  readonly y: number
  readonly h: number
}

/** The space between two cards: below zero when they overlap. */
function spaceBetween(a: Box, b: Box): number {
  const across = Math.max(a.x, b.x) - Math.min(a.x, b.x) - CARD_WIDTH
  const down = a.y < b.y ? b.y - (a.y + a.h) : a.y - (b.y + b.h)

  return Math.max(across, down)
}

/** The groups of cards that stand close, each in reading order, the groups in reading order too. */
function groupsOf(cards: readonly CardFact[]): CardFact[][] {
  const group = new Map<string, string>(cards.map((card) => [card.id, card.id]))
  const find = (id: string): string => {
    let root = id

    while (group.get(root) !== root) {
      root = group.get(root)!
    }

    return root
  }

  for (let i = 0; i < cards.length; i += 1) {
    for (let j = i + 1; j < cards.length; j += 1) {
      if (spaceBetween(cards[i]!, cards[j]!) <= CLOSE) {
        group.set(find(cards[i]!.id), find(cards[j]!.id))
      }
    }
  }

  const members = new Map<string, CardFact[]>()

  for (const card of cards) {
    const root = find(card.id)

    members.set(root, [...(members.get(root) ?? []), card])
  }

  return [...members.values()]
    .map((cardsOfGroup) => rowsOf(cardsOfGroup).flat())
    .sort((a, b) => topOf(a) - topOf(b) || leftOf(a) - leftOf(b))
}

const topOf = (cards: readonly CardFact[]): number => Math.min(...cards.map((card) => card.y))
const leftOf = (cards: readonly CardFact[]): number => Math.min(...cards.map((card) => card.x))

/** The nearest point of the grid, and never a negative zero. */
const snap = (n: number): number => Math.round(n / GRID) * GRID + 0

/** "right of c1", "below c1". */
const beside = (side: Side, id: string): string => (side === "right" || side === "left" ? `${side} of ${id}` : `${side} ${id}`)

function isFree(spot: Box, others: readonly CardFact[]): boolean {
  return others.every((other) => spaceBetween(spot, other) >= GRID)
}

/** A free place beside a card: right against that side if nothing stands there, else further along it. */
function placeBeside(anchor: CardFact, side: Side, h: number, others: readonly CardFact[]): { x: number; y: number } {
  const spot = {
    x: side === "right" ? anchor.x + CARD_WIDTH + GAP : side === "left" ? anchor.x - CARD_WIDTH - GAP : anchor.x,
    y: side === "below" ? Math.ceil((anchor.y + anchor.h + GAP) / GRID) * GRID : side === "above" ? Math.floor((anchor.y - h - GAP) / GRID) * GRID : anchor.y,
    h,
  }
  const sideways = side === "below" || side === "above"

  while (!isFree(spot, others)) {
    if (sideways) {
      spot.x += GRID
    } else {
      spot.y += GRID
    }
  }

  return { x: spot.x, y: spot.y }
}

/**
 * A place away from every card, where a new group starts. Groups stand in rows: the new one goes to the end of a row,
 * level with its groups, or starts a row under all of them. Across counts less than down, so the canvas grows wider
 * than tall, like a screen.
 */
function placeApart(h: number, others: readonly CardFact[]): { x: number; y: number } {
  if (others.length === 0) {
    return { x: 0, y: 0 }
  }
  const upTo = (n: number): number => Math.ceil(n / GRID) * GRID
  const left = leftOf(others)
  const top = topOf(others)
  const under = upTo(Math.max(...others.map((card) => card.y + card.h)) + APART)
  let best = { x: left, y: under, far: under - top }

  for (const y of new Set(groupsOf(others).map(topOf))) {
    const inRow = others.filter((card) => card.y < y + h + APART && card.y + card.h > y - APART)
    const x = upTo(Math.max(...inRow.map((card) => card.x + CARD_WIDTH)) + APART)
    const far = Math.max((x - left) / WIDER, y - top)

    if (far < best.far) {
      best = { x, y, far }
    }
  }

  return { x: best.x, y: best.y }
}

const where = "near= puts it beside that card and into its group (side= right, below, left or above; right if left out)"

const ABOUT: ActionDescriptor = {
  name: "about",
  description: "Say which question this canvas explores",
  params: { text: { type: "string", required: true } },
}

const ADD: ActionDescriptor = {
  name: "add",
  description: `Add a card. ${where}. Without near= it starts a new group`,
  params: {
    title: { type: "string", required: true },
    text: { type: "string" },
    near: { type: "string", description: "a card's id" },
    side: { type: "string" },
    x: { type: "number" },
    y: { type: "number" },
  },
}

const WRITE: ActionDescriptor = {
  name: "write",
  description: "Change a card's title, its text, or both",
  params: { id: { type: "string", required: true }, title: { type: "string" }, text: { type: "string" } },
}

const MOVE: ActionDescriptor = {
  name: "move",
  description: `Move a card. ${where}`,
  params: {
    id: { type: "string", required: true },
    near: { type: "string", description: "a card's id" },
    side: { type: "string" },
    x: { type: "number" },
    y: { type: "number" },
  },
}

const REMOVE: ActionDescriptor = {
  name: "remove",
  description: "Remove a card and its links",
  params: { id: { type: "string", required: true } },
}

const LINK: ActionDescriptor = {
  name: "link",
  description: "Say how one card bears on another, or change what an existing link says",
  params: {
    from: { type: "string", required: true },
    to: { type: "string", required: true },
    label: { type: "string", description: "a few words, such as: so, because, but, example of" },
  },
}

const UNLINK: ActionDescriptor = {
  name: "unlink",
  description: "Remove the link from one card to another",
  params: { from: { type: "string", required: true }, to: { type: "string", required: true } },
}

/** What changes the cards that are there. Only what can succeed now: a link needs two cards. */
function onCards(state: Readonly<CanvasState>): ActionDescriptor[] {
  return [
    ...(state.cards.length > 0 ? [WRITE, MOVE, REMOVE] : []),
    ...(state.cards.length > 1 ? [LINK] : []),
    ...(state.links.length > 0 ? [UNLINK] : []),
  ]
}

function offered(state: Readonly<CanvasState>): ActionDescriptor[] {
  return [ABOUT, ...(state.cards.length < MAX_CARDS ? [ADD] : []), ...onCards(state)]
}

function view(state: Readonly<CanvasState>, route: string): BabaView {
  const cards = state.cards.map(factOf)
  const groups = groupsOf(cards)
  const facts: CanvasFacts = {
    about: state.about,
    cards: groups.flat(),
    links: state.links,
    groups: groups.map((group) => group.map((card) => card.id)),
  }
  const canvasTitle = state.about || "A canvas without a question"

  if (route === "/") {
    return { route, title: canvasTitle, facts: { ...facts }, actions: offered(state) }
  }

  const id = route.startsWith("/card/") ? route.slice("/card/".length) : ""
  const card = cards.find((one) => one.id === id)

  if (!card) {
    return { route, title: canvasTitle, facts: { ...facts, missing: route }, actions: [], links: ["/"] }
  }

  return { route, title: card.title, facts: { ...facts, card: card.id }, actions: onCards(state), links: ["/"] }
}

const refuse = (reason: string): ActResult => ({ ok: false, status: 422, reason })

/** Reads the params of one call and collects everything wrong with them, so one refusal names every gap. */
function reader(payload: unknown, state: Readonly<CanvasState>) {
  const given = (typeof payload === "object" && payload !== null ? payload : {}) as Record<string, unknown>
  const gaps: string[] = []
  const ids = (): string => (state.cards.length > 0 ? state.cards.map((card) => card.id).join(", ") : "there is no card")

  const text = (key: string, max: number, need: "required" | "optional" | "may be empty"): string | undefined => {
    const value = given[key]

    if (value === undefined || value === null) {
      if (need === "required") {
        gaps.push(`${key}= is missing`)
      }

      return undefined
    }
    const said = String(value).trim()

    if (said === "" && need !== "may be empty") {
      gaps.push(`${key}= is empty`)
    } else if (said.length > max) {
      gaps.push(`${key}= has ${said.length} characters, and at most ${max} fit`)
    }

    return said
  }

  const card = (key: string, need: "required" | "optional"): Card | undefined => {
    const value = given[key]

    if (value === undefined || value === null) {
      if (need === "required") {
        gaps.push(`${key}= is missing (a card's id: ${ids()})`)
      }

      return undefined
    }
    const found = state.cards.find((one) => one.id === String(value))

    if (!found) {
      gaps.push(`${key}=${String(value)} is no card (${ids()})`)
    }

    return found
  }

  const number = (key: string): number | undefined => {
    const value = given[key]

    if (value === undefined || value === null) {
      return undefined
    }
    const n = typeof value === "number" ? value : Number(String(value).trim() || "x")

    if (!Number.isFinite(n)) {
      gaps.push(`${key}=${String(value)} is not a number`)

      return undefined
    }

    return snap(n)
  }

  /** Where a card should go: a point, or a side of another card, or nowhere said. */
  const place = (): { at?: { x: number; y: number }; near?: Card; side: Side } => {
    const x = number("x")
    const y = number("y")
    const near = card("near", "optional")
    const side = given.side === undefined || given.side === null ? "right" : String(given.side)

    if ((given.x === undefined) !== (given.y === undefined)) {
      gaps.push("x= and y= go together")
    }
    if (given.x !== undefined && given.near !== undefined) {
      gaps.push("give near= or x= and y=, not both")
    }
    if (!(SIDES as readonly string[]).includes(side)) {
      gaps.push(`side=${side} is not one of ${SIDES.join(", ")}`)
    }
    if (given.side !== undefined && given.near === undefined) {
      gaps.push("side= needs near=")
    }

    return { ...(x !== undefined && y !== undefined ? { at: { x, y } } : {}), ...(near ? { near } : {}), side: side as Side }
  }

  return { given, gaps, text, card, place }
}

function act(state: CanvasState, action: string, payload: unknown): ActResult {
  const read = reader(payload, state)
  const refusal = (): ActResult | null => (read.gaps.length > 0 ? refuse(`${action}: ${read.gaps.join("; ")}`) : null)
  const others = (except?: string): CardFact[] => state.cards.filter((card) => card.id !== except).map(factOf)

  if (!offered(state).some((one) => one.name === action)) {
    const names = offered(state).map((one) => one.name).join(", ")

    return refuse(`"${action}" cannot be done now. What can: ${names}`)
  }

  switch (action) {
    case "about": {
      const text = read.text("text", MAX_ABOUT, "required")

      if (refusal()) {
        return refusal()!
      }
      state.about = text!

      return { ok: true, summary: `the canvas explores: ${text}` }
    }

    case "add": {
      const title = read.text("title", MAX_TITLE, "required")
      const text = read.text("text", MAX_TEXT, "may be empty") ?? ""
      const place = read.place()

      if (refusal()) {
        return refusal()!
      }
      const h = heightOf(text)
      const spot = place.at ?? (place.near ? placeBeside(factOf(place.near), place.side, h, others()) : placeApart(h, others()))
      const id = `c${state.nextCard}`

      state.nextCard += 1
      state.cards.push({ id, title: title!, text, ...spot })

      return { ok: true, summary: place.near ? `added ${id} ${beside(place.side, place.near.id)}` : place.at ? `added ${id}` : `added ${id} as a new group` }
    }

    case "write": {
      const card = read.card("id", "required")
      const title = read.text("title", MAX_TITLE, "optional")
      const text = read.text("text", MAX_TEXT, "may be empty")

      if (title === undefined && text === undefined) {
        read.gaps.push("give title=, text=, or both")
      }
      if (refusal()) {
        return refusal()!
      }
      card!.title = title ?? card!.title
      card!.text = text ?? card!.text

      return { ok: true, summary: `wrote ${card!.id}` }
    }

    case "move": {
      const card = read.card("id", "required")
      const place = read.place()

      if (!place.at && !place.near && read.given.near === undefined) {
        read.gaps.push("say where: near= (with side=) or x= and y=")
      }
      if (card && place.near?.id === card.id) {
        read.gaps.push("a card cannot stand near itself")
      }
      if (refusal()) {
        return refusal()!
      }
      const spot = place.at ?? placeBeside(factOf(place.near!), place.side, heightOf(card!.text), others(card!.id))

      card!.x = spot.x
      card!.y = spot.y

      return { ok: true, summary: place.near ? `moved ${card!.id} ${beside(place.side, place.near.id)}` : `moved ${card!.id}` }
    }

    case "remove": {
      const card = read.card("id", "required")

      if (refusal()) {
        return refusal()!
      }
      const gone = state.links.filter((link) => link.from === card!.id || link.to === card!.id).length

      state.cards = state.cards.filter((one) => one.id !== card!.id)
      state.links = state.links.filter((link) => link.from !== card!.id && link.to !== card!.id)

      return { ok: true, summary: gone > 0 ? `removed ${card!.id} and ${gone} of its links` : `removed ${card!.id}` }
    }

    case "link": {
      const from = read.card("from", "required")
      const to = read.card("to", "required")
      const label = read.text("label", MAX_LABEL, "may be empty") ?? ""

      if (from && to && from.id === to.id) {
        read.gaps.push("a card cannot link to itself")
      }
      if (refusal()) {
        return refusal()!
      }
      const link = state.links.find((one) => one.from === from!.id && one.to === to!.id)

      if (link) {
        link.label = label
      } else {
        state.links.push({ from: from!.id, to: to!.id, label })
      }

      return { ok: true, summary: `${from!.id} → ${to!.id}${label ? ` (${label})` : ""}` }
    }

    case "unlink": {
      const from = read.card("from", "required")
      const to = read.card("to", "required")

      if (from && to && !state.links.some((link) => link.from === from.id && link.to === to.id)) {
        const leaving = state.links.filter((link) => link.from === from.id).map((link) => link.to)

        read.gaps.push(`there is no link from ${from.id} to ${to.id} (${from.id} links to: ${leaving.join(", ") || "nothing"})`)
      }
      if (refusal()) {
        return refusal()!
      }
      state.links = state.links.filter((link) => !(link.from === from!.id && link.to === to!.id))

      return { ok: true, summary: `removed the link ${from!.id} → ${to!.id}` }
    }

    default:
      return refuse(`"${action}" is not an action of a canvas`)
  }
}

const FORM = "canvas/1"

/** Makes an empty canvas, or takes the one it finds. It refuses another form and anything that is not a canvas. */
function boot(found: Found | null): CanvasState {
  if (!found) {
    return { about: "", cards: [], links: [], nextCard: 1 }
  }
  // A canvas saved before forms existed names none, and has the form of canvas/1.
  if (found.form !== FORM && found.form !== "") {
    throw new Error(`this state has the form ${found.form}, and this canvas reads only ${FORM}`)
  }

  const state = found.body as Partial<CanvasState> | null

  if (!state || typeof state.about !== "string" || !Array.isArray(state.cards) || !Array.isArray(state.links) || typeof state.nextCard !== "number") {
    throw new Error("this state is not a canvas: it needs about, cards, links and nextCard")
  }

  return state as CanvasState
}

export const createCanvas = (): BabaFirmware =>
  defineFirmware<CanvasState>({
    form: FORM,
    about: {
      name: "canvas",
      description: "Make one to draft and explore an idea in space: cards, groups of cards, and links between them",
      version: "0.1.0",
    },
    boot,
    view,
    text: tellCanvas,
    act,
  })

if (typeof window !== "undefined") {
  registerBaba(createCanvas())
}
