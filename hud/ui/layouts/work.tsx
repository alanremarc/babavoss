// What the person came for: something that plays or is seen whole, or something to read.
import { useContext } from "react"
import type { ReactNode } from "react"
import { cn } from "../cn.ts"
import { Layout, Pane, SlotPlace, useTop } from "./slot.tsx"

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
      {top && (
        <div data-tools-pad className="grid shrink-0 gap-1.5 px-1.5 pb-1">
          {top}
        </div>
      )}
      <div
        data-tools-pad={!top || undefined}
        className={cn("flex min-h-0 min-w-0 flex-1 flex-col justify-center", !flush && "px-3 pb-3")}
      >
        {children}
      </div>
    </Layout>
  )
}

/** For what is read from top to bottom. Lead with `Section`, `Facts`, `Markdown` and `Rows`. */
export function Document({
  top,
  children,
}: {
  /** A `SearchField` or a `Toolbar` floats over it. Anything else, such as `FileTabs`, stays above it. */
  top?: ReactNode
  children?: ReactNode
}) {
  const { heading } = useContext(SlotPlace)
  const { still, body } = useTop(top)
  return (
    <Layout name="Document">
      {body(
        <>
          {still && (
            <div data-tools-pad className="grid shrink-0 gap-1.5 px-1.5 pb-1">
              {still}
            </div>
          )}
          <Pane under={!still} className="avatar-room px-2">
            <div className="mx-auto grid w-full max-w-2xl gap-5 pt-1">
              {heading}
              {children}
            </div>
          </Pane>
        </>
      )}
    </Layout>
  )
}
