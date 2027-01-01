// What leads to the work: things inside things, or a list.
import { useContext } from "react"
import type { ReactNode } from "react"
import { cn } from "../cn.ts"
import { Layout, Pane, SlotPlace, useTop } from "./slot.tsx"

/** For things inside things, such as chapters or files. Lead with a `Tree`. */
export function Outline({
  top,
  children,
}: {
  /** A `SearchField` or a `Toolbar` floats over it. Anything else, such as a `Segmented`, stays above it. */
  top?: ReactNode
  children?: ReactNode
}) {
  const { still, body } = useTop(top)
  return (
    <Layout name="Outline" bias={{ dense: true }}>
      {body(
        <>
          {still && (
            <div data-tools-pad className="grid shrink-0 grid-cols-1 gap-1.5 px-1.5 pb-2">
              {still}
            </div>
          )}
          <Pane under={!still} className="avatar-room pl-1">
            <div className="grid grid-cols-1 gap-3">{children}</div>
          </Pane>
        </>
      )}
    </Layout>
  )
}

/** For objects of one kind. Lead with `Rows`. In the side its rows are dense, as the work they have room for a second line. */
export function List({
  top,
  children,
}: {
  /** A `SearchField` or a `Toolbar` floats over it. Anything else stays above it. */
  top?: ReactNode
  children?: ReactNode
}) {
  const { name, heading } = useContext(SlotPlace)
  const { still, body } = useTop(top)
  const dense = name === "side"
  // What is compared or chosen by its look takes the width that a text would leave.
  const column = dense ? "" : "mx-auto w-full max-w-2xl group-has-data-wide/list:max-w-6xl"
  return (
    <Layout name="List" bias={{ dense }} className="group/list">
      {body(
        <>
          {still && (
            <div
              data-tools-pad
              className={cn("shrink-0 pb-2", dense ? "px-1.5" : "overflow-hidden px-2 pt-1 [scrollbar-gutter:stable]")}
            >
              <div className={cn("grid grid-cols-1", heading ? "gap-3" : "gap-1.5", column)}>
                {heading}
                <div className={cn("grid grid-cols-1 gap-1.5", !dense && "px-2.5")}>{still}</div>
              </div>
            </div>
          )}
          <Pane under={!still} className={cn("avatar-room", dense ? "pl-1" : "px-2")}>
            <div className={cn("grid grid-cols-1", dense ? "gap-3" : "gap-5 pt-1", column)}>
              {!still && heading}
              {children}
            </div>
          </Pane>
        </>
      )}
    </Layout>
  )
}
