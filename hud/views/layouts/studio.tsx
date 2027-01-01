// The page layout for making and checking one work: what leads to it, the work, what belongs to it, and its parts.
import type { ReactNode } from "react"
import type { Read } from "../../ui/reads.tsx"
import type { Named, Step } from "../path.ts"
import { Slots } from "./slots.tsx"

export type StudioLevel = Step<StudioView>
/** What one object puts into the slots. */
export interface StudioView extends Named {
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
  /** `Stage`, `Document` or `List`. Beside a `side` that is the way in, it is what stands there before anything is chosen. */
  work?: ReactNode
  /** A `Stage` that stays loaded while `work` shows something else of the object. Without `work` it is what is seen. */
  stage?: ReactNode
  /**
   * Says that it was chosen in the work of the level above, such as a row of a `List`. That work stays, and the
   * `inspector` of this level opens at every width. Hiding it goes back.
   */
  beside?: boolean
  /** `Properties` or `Transcript`: what belongs to the work. The person can hide it. */
  inspector?: ReactNode
  /** `Strip` or `Transport`: what stays under the work. */
  dock?: ReactNode
}

/**
 * What leads to the work at the side, and the open object on one sheet: its header, the work, its properties and its
 * parts. Each level fills the slots for one object, and the innermost one is the work. In a narrow place the side and
 * the sheet take turns, and in the sheet the work and its properties.
 */
export function Studio(props: { levels: readonly StudioLevel[] }) {
  return <Slots page="Studio" {...props} />
}
