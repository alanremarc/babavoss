// A canvas's view told in words for an agent: what the canvas is for, how to work on it, and the cards as they stand

import { canvasFacts, numberOf, rowsOf } from "./facts.ts"
import type { CanvasFacts, CardFact } from "./facts.ts"

/** How much of a card's text the map shows. The card's own route shows all of it. */
const EXCERPT = 140

const HOW = [
  "You and the person think here in space, on one canvas.",
  "- A card holds one idea. Give it a title that can stand alone.",
  "- Cards that stand close form a group. Put a card near the one it belongs with, and start a new group for a new line of thought.",
  "- A link says how one card bears on another: so, because, but, example of.",
  "- Where the person put a card is part of what they mean. Move, rewrite or remove their cards only when they ask.",
].join("\n")

export function tellCanvas(view: SessionView): TextPart[] {
  const facts = canvasFacts(view.facts)

  if (facts.missing) {
    return [{ key: "missing", text: `There is no card at ${facts.missing}. The map of the cards is at /` }]
  }

  const card = facts.cards.find((one) => one.id === facts.card)

  return card ? tellCard(facts, card) : tellMap(facts)
}

/** The whole canvas: every group, and each card with its first words and its links. */
function tellMap(facts: CanvasFacts): TextPart[] {
  const parts: TextPart[] = [
    {
      key: "about",
      text: facts.about
        ? `This canvas explores: ${facts.about}`
        : "This canvas has no question yet. Ask the person what it should explore, then say it.",
      actions: ["about"],
    },
    { key: "how", text: HOW, actions: ["add"] },
  ]

  if (facts.cards.length === 0) {
    return [...parts, { key: "empty", text: "There is no card yet." }]
  }

  const byId = new Map(facts.cards.map((card) => [card.id, card]))
  const groups = facts.groups.map((ids) => ids.map((id) => byId.get(id)!))
  const alone = groups.filter((group) => group.length === 1).map((group) => group[0]!)

  for (const group of groups.filter((one) => one.length > 1)) {
    parts.push({ key: `group ${firstOf(group)}`, text: `A group of ${group.length}, row by row: ${rowsIn(group)}` })
    parts.push(...group.map((card) => cardOnMap(facts, card)))
  }
  if (alone.length > 0) {
    parts.push({
      key: "alone",
      text: `On ${alone.length === 1 ? "its" : "their"} own: ${alone.map((card) => card.id).join(", ")}`,
    })
    parts.push(...alone.map((card) => cardOnMap(facts, card)))
  }

  return [
    ...parts,
    {
      key: "change",
      text: "To change what is there:",
      actions: ["write", "move", "remove", "link", "unlink", "clear"],
    },
  ]
}

/** One card whole: its text, where it stands, and what it is linked to. */
function tellCard(facts: CanvasFacts, card: CardFact): TextPart[] {
  const byId = new Map(facts.cards.map((one) => [one.id, one]))
  const group = (facts.groups.find((ids) => ids.includes(card.id)) ?? []).map((id) => byId.get(id)!)
  const links = linksOf(facts, card, (id) => `${id} ${byId.get(id)?.title ?? ""}`)
  const standing =
    group.length > 1 ? `It stands in a group of ${group.length}, row by row: ${rowsIn(group)}` : "It stands on its own."

  return [
    { key: `card ${card.id}`, text: `${card.id} ${card.title}\n${card.text || "It has no text."}` },
    { key: "where", text: `${standing}\nIts place: x ${card.x}, y ${card.y}.` },
    { key: "links", text: links.length > 0 ? links.join("\n") : "No link touches it." },
    { key: "change", text: `To change it, use id=${card.id}:`, actions: ["write", "move", "remove", "link", "unlink"] },
  ]
}

function cardOnMap(facts: CanvasFacts, card: CardFact): TextPart {
  const lines = [`${card.id} ${card.title}`]
  const text = card.text.replace(/\s+/g, " ")
  const links = linksOf(facts, card, (id) => id)

  if (text.length > EXCERPT) {
    lines.push(`   ${text.slice(0, EXCERPT).trimEnd()}… (all of it: /card/${card.id})`)
  } else if (text) {
    lines.push(`   ${text}`)
  }
  if (links.length > 0) {
    lines.push(`   ${links.join(" · ")}`)
  }

  return { key: `card ${card.id}`, text: lines.join("\n") }
}

/** The links that leave a card, then those that reach it. */
function linksOf(facts: CanvasFacts, card: CardFact, named: (id: string) => string): string[] {
  const said = (label: string): string => (label ? ` (${label})` : "")

  return [
    ...facts.links.filter((link) => link.from === card.id).map((link) => `→ ${named(link.to)}${said(link.label)}`),
    ...facts.links.filter((link) => link.to === card.id).map((link) => `← ${named(link.from)}${said(link.label)}`),
  ]
}

const rowsIn = (group: readonly CardFact[]): string =>
  rowsOf(group)
    .map((row) => row.map((card) => card.id).join(" "))
    .join(" / ")

/** The card of a group with the lowest number: a group keeps its key while that card stays in it. */
const firstOf = (group: readonly CardFact[]): string =>
  [...group].sort((a, b) => numberOf(a.id) - numberOf(b.id))[0]!.id
