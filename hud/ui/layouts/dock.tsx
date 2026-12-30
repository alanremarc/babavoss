// What stays under the work: its parts as pictures, or its time.
import { useRef } from "react"
import type { CSSProperties, KeyboardEvent, ReactNode } from "react"
import { Layout } from "./slot.tsx"

const ends =
  "flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5"

/** For the parts of the work as pictures in their order. Lead with `Rows` whose rows have a `picture`. */
export function Strip({
  ratio = 9 / 16,
  start,
  end,
  children,
}: {
  /** The width of a picture divided by its height. */
  ratio?: number
  /** Controls before the pictures, such as a play button. */
  start?: ReactNode
  end?: ReactNode
  children?: ReactNode
}) {
  const follow = useRef(true)
  function move(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!step || e.defaultPrevented || !(e.target as Element).matches("[data-object]")) return
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-object]")]
    e.preventDefault()
    rows[rows.indexOf(e.target as HTMLElement) + step]?.focus()
  }
  return (
    <Layout name="Strip" bias={{ follow }} className="h-19 flex-none flex-row items-center gap-1 px-1">
      {start && <div className={ends}>{start}</div>}
      <div
        className="pane flex h-full flex-1 [scrollbar-gutter:auto] [scrollbar-width:none] items-center gap-3 px-1"
        style={{ "--ratio": ratio } as CSSProperties}
        onKeyDown={move}
      >
        {children}
      </div>
      {end && <div className={ends}>{end}</div>}
    </Layout>
  )
}

/** For the time of the work. Lead with a play button, a `Timeline` and the time in words. */
export function Transport({ children }: { children?: ReactNode }) {
  return (
    <Layout
      name="Transport"
      className="h-10 flex-none flex-row items-center gap-2 px-2 text-sm text-muted-foreground tabular-nums [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5"
    >
      {children}
    </Layout>
  )
}
