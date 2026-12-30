// What the person came for: something that plays or is seen whole, or something to read.
import { useContext } from "react"
import type { ReactNode } from "react"
import { cn } from "../cn.ts"
import { Layout, Pane, SlotPlace } from "./slot.tsx"

/** For work that is seen whole and does not scroll, such as a player, a picture or a canvas. Lead with a `Page` or a `Preview`. */
export function Stage({
  top,
  flush = false,
  children,
}: {
  /** What stays above it, such as `FileTabs`. */
  top?: ReactNode
  /** Lets the work reach the edges, such as for a diff or an editor. */
  flush?: boolean
  children?: ReactNode
}) {
  return (
    <Layout name="Stage" className="overflow-hidden">
      {top && <div className="grid shrink-0 gap-1.5 px-1.5 pb-1">{top}</div>}
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col justify-center", !flush && "px-3 pb-3")}>{children}</div>
    </Layout>
  )
}

/** For what is read from top to bottom. Lead with `Section`, `Facts`, `Markdown` and `Rows`. */
export function Document({
  top,
  children,
}: {
  /** What stays above it, such as `FileTabs`. */
  top?: ReactNode
  children?: ReactNode
}) {
  return (
    <Layout name="Document">
      {top && <div className="grid shrink-0 gap-1.5 px-1.5 pb-1">{top}</div>}
      <Pane className="avatar-room px-2">
        <div className="mx-auto grid w-full max-w-2xl gap-5 pt-1">
          {useContext(SlotPlace).heading}
          {children}
        </div>
      </Pane>
    </Layout>
  )
}
