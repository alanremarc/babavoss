// The page layout for looking something up: one object at a time, from what needs a decision down to its evidence.
import type { ReactNode } from "react"
import type { Read } from "../../ui/screen.tsx"
import type { Named, Step } from "../path.ts"
import { Slots } from "./slots.tsx"

export type ColumnLevel = Step<ColumnView>
/** What one object puts on the sheet. */
export interface ColumnView extends Named {
  /** One line under the title. */
  detail?: ReactNode
  actions?: ReactNode
  /** A `Toolbar` for the work, such as the choice between its views. */
  toolbar?: ReactNode
  /** What this object reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  /** `Document` or `List`. */
  work?: ReactNode
}

/** One object at a time in a column, with the way back over it. Each level is one object, and the innermost one is shown. */
export function Column(props: { id: string; levels: readonly ColumnLevel[] }) {
  return <Slots page="Column" {...props} />
}
