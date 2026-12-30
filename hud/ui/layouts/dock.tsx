// What stays under the work: its parts as pictures, or its time.
import { useRef } from "react"
import type { CSSProperties, ReactNode } from "react"
import { cn } from "../cn.ts"
import { moveAcross } from "../rows.tsx"
import { Layout } from "./slot.tsx"

const ends =
  "flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums [&_[data-size=icon]]:size-7 [&_[data-size=icon]_svg]:size-3.5"

/** For the parts of the work as pictures in their order. Lead with `Rows` whose rows have a `picture`. */
export function Strip({
  ratio = 9 / 16,
  time,
  start,
  end,
  children,
}: {
  /** The width of a picture divided by its height. */
  ratio?: number
  /** A `Timeline` over the pictures, for parts that take time. */
  time?: ReactNode
  /** Controls before the pictures, such as a play button. */
  start?: ReactNode
  end?: ReactNode
  children?: ReactNode
}) {
  const follow = useRef(true)
  return (
    <Layout
      name="Strip"
      bias={{ follow }}
      className={cn("flex-none flex-row items-center gap-1 px-1", time ? "h-22" : "h-19")}
    >
      {start && <div className={ends}>{start}</div>}
      <div className="flex h-full min-w-0 flex-1 flex-col">
        {time && <div className="flex shrink-0 px-1">{time}</div>}
        <div
          className="pane flex flex-1 [scrollbar-gutter:auto] [scrollbar-width:none] items-center gap-3 px-1"
          style={{ "--ratio": ratio } as CSSProperties}
          onKeyDown={moveAcross}
        >
          {children}
        </div>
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
