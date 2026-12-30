// What leads to the work: things inside things, or a list.
import { useContext } from "react"
import type { ReactNode } from "react"
import { cn } from "../cn.ts"
import { Layout, Pane, SlotPlace } from "./slot.tsx"

/** For things inside things, such as chapters or files. Lead with a `Tree`. */
export function Outline({
  top,
  children,
}: {
  /** What stays above it, such as a `SearchField` or a `Segmented`. */
  top?: ReactNode
  children?: ReactNode
}) {
  return (
    <Layout name="Outline" bias={{ dense: true }}>
      {top && <div className="grid shrink-0 gap-1.5 px-1.5 pb-2">{top}</div>}
      <Pane className="avatar-room pl-1">
        <div className="grid gap-3">{children}</div>
      </Pane>
    </Layout>
  )
}

/** For objects of one kind. Lead with `Rows`. In the side its rows are dense, as the work they have room for a second line. */
export function List({ top, children }: { top?: ReactNode; children?: ReactNode }) {
  const dense = useContext(SlotPlace).name === "side"
  const column = dense ? "" : "mx-auto w-full max-w-2xl"
  return (
    <Layout name="List" bias={{ dense }}>
      {top && <div className={cn("grid shrink-0 gap-1.5 px-1.5 pb-2", column)}>{top}</div>}
      <Pane className="avatar-room pl-1">
        <div className={cn("grid", dense ? "gap-3" : "gap-5", column)}>{children}</div>
      </Pane>
    </Layout>
  )
}
