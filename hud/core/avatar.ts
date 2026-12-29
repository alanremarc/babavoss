// The avatar that tells one session from another: a bold shape on a disc, in one hue, which follows from the session's id alone

export interface AvatarShape {
  readonly hue: number
  /** A bright shape on a deep disc, instead of a deep one on a pale disc. */
  readonly isDeep: boolean
  /** SVG path of the shape. Drawn with a round outline of `AVATAR_OUTLINE`, which softens its corners. */
  readonly path: string
  /** SVG path of what is taken out of the shape again, or empty. */
  readonly cut: string
}

/** The disc has this radius around 0,0. */
export const AVATAR_RADIUS = 50
export const AVATAR_OUTLINE = 6

/** Shapes stay inside a circle of this radius. */
const R = 32
/** Few steps, each far from the next: the avatar is 14 to 16 pixels wide. */
const HUES = Array.from({ length: 12 }, (_, step) => step * 30)

type Point = readonly [x: number, y: number]
interface Drawing {
  readonly shape: readonly (readonly Point[])[]
  readonly cut?: readonly (readonly Point[])[]
}

/** Makes every choice of a drawing. */
type Pick = <T>(from: readonly T[]) => T

const polar = (angle: number, distance: number): Point => [
  Math.sin(angle * 2 * Math.PI) * distance,
  -Math.cos(angle * 2 * Math.PI) * distance,
]
const range = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index)
const circle = (r: number, [x, y]: Point = [0, 0]): readonly Point[] =>
  range(28).map((index) => {
    const [dx, dy] = polar(index / 28, r)

    return [x + dx, y + dy]
  })
/** A part of a disc, from one angle to another, in turns. */
const slice = (from: number, to: number, r: number): readonly Point[] =>
  range(21).map((index) => polar(from + ((to - from) * index) / 20, r))
const turned = (points: readonly Point[], turn: number): readonly Point[] => {
  const [sin, cos] = [Math.sin(turn * 2 * Math.PI), Math.cos(turn * 2 * Math.PI)]

  return points.map(([x, y]) => [x * cos - y * sin, x * sin + y * cos])
}
/** A leaf that points up, from one distance to another. */
const leaf = (from: number, to: number, width: number): readonly Point[] => {
  const side = (sign: number) =>
    range(9).map((index): Point => [
      sign * width * Math.sin((index / 8) * Math.PI),
      -(from + ((to - from) * index) / 8),
    ])

  return [...side(1), ...[...side(-1)].reverse()]
}

/** Families that nobody takes for each other, also when they are small. None looks like a control: no plus, no cross, no bars. */
const FAMILIES: readonly ((pick: Pick) => Drawing)[] = [
  function flower(pick) {
    const count = pick([3, 4, 5, 6])
    const distance = R * 0.55
    const r = Math.min(R - distance, distance * Math.sin(Math.PI / count) * 1.15)

    return {
      shape: [...range(count).map((index) => circle(r, polar(index / count, distance))), circle(distance * 0.8)],
      cut: pick([true, false]) ? [circle(9)] : [],
    }
  },
  function star(pick) {
    const [count, inner] = pick([
      [4, 0.36],
      [5, 0.48],
      [6, 0.55],
      [8, 0.62],
    ] as const)

    return { shape: [range(count * 2).map((index) => polar(index / count / 2, index % 2 === 0 ? R : R * inner))] }
  },
  function polygon(pick) {
    const [count, turn] = pick([
      [3, 0],
      [3, 0.5],
      [4, 0],
      [4, 0.125],
      [5, 0],
      [6, 0],
    ] as const)

    return {
      shape: [range(count).map((index) => polar(index / count + turn, R * 0.95))],
      cut: pick([true, false]) ? [circle(10)] : [],
    }
  },
  function hourglass(pick) {
    const half: readonly Point[] = [
      [0, 0],
      [R * 0.72, -R * 0.72],
      [-R * 0.72, -R * 0.72],
    ]
    const turn = pick([0, 0.125, 0.25])

    return { shape: [turned(half, turn), turned(half, turn + 0.5)] }
  },
  function eye(pick) {
    const turn = pick([0, 0.125, 0.25, 0.375])
    const lens = leaf(-R, R, 19)

    return { shape: [turned(lens, turn)], cut: [circle(9)] }
  },
  function arch(pick) {
    const turn = pick([0, 0.25, 0.5, 0.75])
    const bow = [...slice(-0.25, 0.25, R), ...[...slice(-0.25, 0.25, R * 0.45)].reverse()].map(([x, y]): Point => [
      x,
      y + R / 2,
    ])

    return { shape: [turned(bow, turn)] }
  },
  function moon(pick) {
    const turn = pick([0.125, 0.375, 0.625, 0.875])

    return { shape: [circle(R)], cut: [circle(R * 0.85, polar(turn, R * 0.62))] }
  },
  function ring(pick) {
    return { shape: [circle(R)], cut: [circle(pick([14, 24]))] }
  },
  function dots(pick) {
    const [count, turn, r] = pick([
      [2, 0.25, 13],
      [2, 0.125, 13],
      [3, 0, 11],
      [3, 0.5, 11],
      [4, 0.125, 9],
    ] as const)

    return { shape: range(count).map((index) => circle(r, polar(index / count + turn, R - r))) }
  },
  function leaves(pick) {
    const [count, turn, width] = pick([
      [2, 0.125, 13],
      [3, 0, 10],
      [3, 0.5, 10],
      [5, 0, 7],
      [6, 0, 5],
    ] as const)

    return { shape: range(count).map((index) => turned(leaf(2, R, width), index / count + turn)) }
  },
  function halves(pick) {
    const turn = pick([0, 0.125, 0.25, 0.375])

    return pick([
      { shape: [slice(turn, turn + 0.5, R)] },
      {
        shape: [
          [[0, 0], ...slice(turn, turn + 0.25, R)],
          [[0, 0], ...slice(turn + 0.5, turn + 0.75, R)],
        ],
      },
      { shape: [[[0, 0], ...slice(turn, turn + 0.75, R)]] },
    ])
  },
  function drop(pick) {
    const turn = pick([0, 0.125, 0.5, 0.875])
    const body = range(33).map((index): Point => {
      const angle = (index / 32) * 2 * Math.PI

      return [R * 0.72 * Math.sin(angle) * Math.sin(angle / 2) ** 1.4, -R * 0.96 * Math.cos(angle)]
    })

    return { shape: [turned(body, turn)] }
  },
  function heart(pick) {
    const body = range(40).map((index): Point => {
      const t = (index / 40) * 2 * Math.PI

      return [
        R * 0.94 * Math.sin(t) ** 3,
        -R * (0.76 * Math.cos(t) - 0.29 * Math.cos(2 * t) - 0.12 * Math.cos(3 * t) - 0.06 * Math.cos(4 * t)),
      ]
    })

    return { shape: [turned(body, pick([0, 0.5]))] }
  },
]

/** Numbers in [0, 1) that follow from the seed (FNV-1a into Mulberry32): ids that differ in one character look unrelated. */
function drawsFrom(seed: string): () => number {
  let state = 2166136261
  for (let i = 0; i < seed.length; i += 1) state = Math.imul(state ^ seed.charCodeAt(i), 16777619)

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pathOf = (polygons: Drawing["shape"] = []): string =>
  polygons.map((points) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`).join("")

export function avatarShape(sessionId: string): AvatarShape {
  const draw = drawsFrom(sessionId)
  const pick: Pick = (from) => from[Math.floor(draw() * from.length)]!
  const hue = pick(HUES)
  const isDeep = pick([true, false])
  const { shape, cut } = pick(FAMILIES)(pick)

  return { hue, isDeep, path: pathOf(shape), cut: pathOf(cut) }
}
