// What a canvas's view holds: the one shape its program makes, and its text and its screen both read

/** Every card is this wide. The program decides a card's size, so the text and the screen agree on what stands close. */
export const CARD_WIDTH = 240

/** Positions lie on this grid. */
export const GRID = 20

export const SIDES = ["right", "below", "left", "above"] as const

export type Side = (typeof SIDES)[number]

export interface CardFact {
  readonly id: string
  readonly title: string
  readonly text: string
  readonly x: number
  readonly y: number
  /** Its height on the canvas, which follows from its text. */
  readonly h: number
}

export interface LinkFact {
  readonly from: string
  readonly to: string
  readonly label: string
}

export interface CanvasFacts {
  /** The question the canvas explores. Empty until somebody says it. */
  readonly about: string
  readonly cards: readonly CardFact[]
  readonly links: readonly LinkFact[]
  /** Cards that stand close, by id. Each group is in reading order, and so are the groups. A card alone is a group of one. */
  readonly groups: readonly (readonly string[])[]
  /** The card a route `/card/<id>` is about. */
  readonly card?: string
  /** Set when the route names a card that is not there. */
  readonly missing?: string
}

/** Two cards are in one row while their tops differ by less than this. */
const ROW_SLACK = 40

/** A view's facts as a canvas's. */
export function canvasFacts(facts: Readonly<Record<string, unknown>>): CanvasFacts {
  return facts as unknown as CanvasFacts
}

/** The nearest point of the grid, and never a negative zero. */
export const snap = (n: number): number => Math.round(n / GRID) * GRID + 0

/** The number in a card's id. Later cards have higher ones. */
export const numberOf = (id: string): number => Number(id.slice(1))

/** The rows of a group: cards whose tops are about level, from the top down, each row from the left. */
export function rowsOf(cards: readonly CardFact[]): CardFact[][] {
  const rows: CardFact[][] = []

  for (const card of [...cards].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1]

    if (row && card.y - row[0]!.y < ROW_SLACK) {
      row.push(card)
    } else {
      rows.push([card])
    }
  }

  return rows.map((row) => row.sort((a, b) => a.x - b.x))
}
