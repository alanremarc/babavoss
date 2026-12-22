// Deterministic round avatar of a baba: rings of circles in half-steps of one hue, mirrored around the centre, drawn from the `babaId`

import { useId } from "react"
import { cn } from "babavoss/ui"

export interface AvatarDot {
  readonly x: number
  readonly y: number
  readonly r: number
  /** Which half-step of the hue fills it: 0 is the lightest. */
  readonly tone: 0 | 1 | 2
}

export interface AvatarShape {
  readonly hue: number
  /** Where the lighter side of the ground lies, in degrees. */
  readonly light: number
  readonly dots: readonly AvatarDot[]
}

/** The drawing area is a circle of this radius around 0,0. */
export const AVATAR_RADIUS = 50

function seedOf(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(i), 16777619)
  }

  return hash >>> 0
}

/** Mulberry32: ids that differ in one character still give unrelated draws. */
function drawsFrom(seed: number): () => number {
  let state = seed

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function ring(count: number, distance: number, r: number, turn: number, tone: AvatarDot["tone"]): AvatarDot[] {
  return Array.from({ length: count }, (_, i) => {
    // The first dot stands straight up, so every ring mirrors left to right.
    const angle = ((i + turn) / count) * 2 * Math.PI - Math.PI / 2

    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, r, tone }
  })
}

/** Few and large: the avatar is mostly seen at 16 to 24 pixels. */
const FOLDS = [2, 3, 4, 5, 6] as const

export function avatarShape(babaId: string): AvatarShape {
  const draw = drawsFrom(seedOf(babaId))
  const pick = <T,>(from: readonly T[]): T => from[Math.floor(draw() * from.length)]!
  const hue = Math.floor(draw() * 18) * 20
  const light = Math.floor(draw() * 8) * 45
  const fold = pick(FOLDS)
  const turn = pick([0, 0.5])
  const dots: AvatarDot[] = []

  // A wide disc behind the ring adds one more half-step.
  if (draw() < 0.4) {
    dots.push({ x: 0, y: 0, r: 34, tone: 2 })
  }

  // The ring's circles stand apart, touch, or overlap; where they overlap, their tones add up.
  const distance = fold === 2 ? 17 : fold === 3 ? 20 : 23
  const touching = distance * Math.sin(Math.PI / fold)
  const r = Math.min(AVATAR_RADIUS - 6 - distance, touching * pick([0.8, 1.12, 1.45]))
  dots.push(...ring(fold, distance, r, turn, 1))

  // A bright core only fits where the ring leaves the centre open or covers it evenly.
  if (draw() < 0.5) {
    dots.push({ x: 0, y: 0, r: fold <= 3 ? 9 : 11, tone: 0 })
  }

  return { hue, light, dots }
}

const TONE = [
  { l: 0.97, c: 0.03, o: 1 },
  { l: 0.88, c: 0.11, o: 0.66 },
  { l: 0.72, c: 0.14, o: 0.42 },
] as const

/** The one mark that identifies a baba. */
export function BabaAvatar({
  babaId,
  muted = false,
  className,
}: {
  readonly babaId: string
  readonly muted?: boolean
  readonly className?: string
}) {
  const id = useId().replace(/[^\w-]/g, "")
  const { hue, light, dots } = avatarShape(babaId)

  return (
    <svg
      viewBox={`${-AVATAR_RADIUS} ${-AVATAR_RADIUS} ${AVATAR_RADIUS * 2} ${AVATAR_RADIUS * 2}`}
      aria-hidden
      data-slot="baba-avatar"
      className={cn("size-4 shrink-0 rounded-full", muted && "opacity-60 saturate-[0.35]", className)}
    >
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} y1={-AVATAR_RADIUS} x2={0} y2={AVATAR_RADIUS} gradientTransform={`rotate(${light})`}>
          <stop offset="0" stopColor={`oklch(0.58 0.15 ${hue})`} />
          <stop offset="1" stopColor={`oklch(0.32 0.1 ${hue + 18})`} />
        </linearGradient>
      </defs>
      <circle r={AVATAR_RADIUS} fill={`url(#${id})`} />
      {dots.map(({ x, y, r, tone }, i) => (
        <circle
          key={i}
          cx={x.toFixed(2)}
          cy={y.toFixed(2)}
          r={r.toFixed(2)}
          fill={`oklch(${TONE[tone].l} ${TONE[tone].c} ${hue})`}
          fillOpacity={TONE[tone].o}
        />
      ))}
    </svg>
  )
}
