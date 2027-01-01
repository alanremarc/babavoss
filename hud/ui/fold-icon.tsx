// One icon that says whether a thing is open, and how it changes when that does.
import { useLayoutEffect, useRef } from "react"
import { ChevronRight } from "lucide-react"
import { cn } from "./cn.ts"
import type { Icon } from "./menu.tsx"

/** How an icon stands in its place. What is left out is as usual. */
export interface IconLook {
  /** From 0 to 1. */
  opacity?: number
  /** 1 is its own size. */
  scale?: number
  /** Degrees, clockwise. */
  rotate?: number
}
/** How an icon changes. The change is instant without a `duration`, and for a person who asked for reduced motion. */
export interface IconMotion {
  /** Milliseconds. */
  duration?: number
  /** A timing function of CSS. */
  easing?: string
  /** How the icon that comes looks at the start. */
  enter?: IconLook
  /** How the icon that goes looks at the end. */
  exit?: IconLook
}
/** The icon of a thing that opens in place. Give it an `open` icon, or a `transform` for the same icon. */
export interface FoldIcon {
  closed: Icon
  /** Takes the place of the closed icon. Without it the closed one stays. */
  open?: Icon
  /** How the icon looks while open, such as turned by 90 degrees. */
  transform?: IconLook
  motion?: IconMotion
}

/** Stands for anything that opens and has no icon of its own. */
export const caret: FoldIcon = { closed: ChevronRight, transform: { rotate: 90 }, motion: { duration: 160 } }

/** Draws the icon for its state. Both icons of a pair lie in the same place. */
export function FoldMark({ icon, open }: { icon: Icon | FoldIcon; open: boolean }) {
  if (!("closed" in icon)) return <Glyph icon={icon} shown />
  const { closed, open: other, transform, motion } = icon
  if (!other) return <Glyph icon={closed} shown look={open ? transform : undefined} motion={motion} />
  return (
    <>
      <Glyph icon={closed} shown={!open} motion={motion} />
      <Glyph icon={other} shown={open} look={transform} motion={motion} />
    </>
  )
}

const styleOf = ({ opacity = 1, scale = 1, rotate = 0 }: IconLook = {}) => ({
  opacity: String(opacity),
  scale: String(scale),
  rotate: rotate + "deg",
})

function Glyph({
  icon: Icon,
  shown,
  look,
  motion,
}: {
  icon: Icon
  shown: boolean
  look?: IconLook
  motion?: IconMotion
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const before = useRef<{ shown: boolean; look?: IconLook }>(undefined)
  const running = useRef<Animation>(undefined)
  const style = styleOf(look)
  // A row that scrolls into view is drawn as it is. Only a change in front of the person moves.
  useLayoutEffect(() => {
    const was = before.current
    before.current = { shown, look }
    if (!was) return
    const glyph = ref.current!
    // A change in the middle of another one goes on from where that one is.
    const now = running.current?.playState === "running" && getComputedStyle(glyph)
    const from = now
      ? { opacity: now.opacity, scale: now.scale, rotate: now.rotate }
      : styleOf(was.shown ? was.look : motion?.enter)
    running.current?.cancel()
    if (!motion?.duration || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const to = shown ? style : styleOf(motion.exit)
    running.current = glyph.animate(
      [
        { ...from, visibility: "visible" },
        { ...to, visibility: "visible" },
      ],
      { duration: motion.duration, easing: motion.easing ?? "cubic-bezier(0.2, 0, 0, 1)" }
    )
  }, [shown, style.opacity, style.scale, style.rotate])
  return (
    <span
      ref={ref}
      data-glyph={shown ? "shown" : "hidden"}
      className={cn("pointer-events-none col-start-1 row-start-1", !shown && "invisible")}
      style={look && style}
    >
      <Icon className="size-3.5" />
    </span>
  )
}
