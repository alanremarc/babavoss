// The page layout for going through many objects: what leads to them, and the one that is open.
import type { ReactNode } from "react"
import type { Read } from "../../ui/screen.tsx"
import type { Named, Step } from "../path.ts"
import { Slots } from "./slots.tsx"

export type SplitLevel = Step<SplitView>
/** What one object puts into the slots. */
export interface SplitView extends Named {
  /** One quiet fact after the title. */
  detail?: ReactNode
  actions?: ReactNode
  /** A `Toolbar` for the work, such as the choice between its views. */
  toolbar?: ReactNode
  /** What this object reads. It gets the refresh button, the progress and the errors. */
  reads?: Read | readonly Read[]
  /** `Outline` or `List`: what leads to the levels below. It stays while they are open. Give nothing while `reads` wait for the first answer: its place is kept. */
  side?: ReactNode
  /** A `Select` of what the side leads through, such as one of several courses. It stands over the side in place of the title. */
  scope?: ReactNode
  /** `Document`, `List` or `Stage`. Beside a `side` that is the way in, it is what stands there before anything is chosen. */
  work?: ReactNode
}

/**
 * Many objects at the side and the open one on a sheet, such as files, tickets or notes. In a narrow place it shows one
 * of both. For work that has properties or parts of its own take `Studio`.
 */
export function Split(props: { levels: readonly SplitLevel[] }) {
  return <Slots page="Split" {...props} />
}
