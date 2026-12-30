// What the layout around a part tells it, so that the part finds its size and look.
import { createContext, useContext } from "react"
import type { RefObject } from "react"
import type { RowColumn } from "../core/columns.ts"
import type { SlotLayout } from "../core/layouts.ts"

export interface BiasOf {
  /** The slot layout, the bar over one, or the head of a side. Outside of them a part has its usual look. */
  layout?: SlotLayout | "Bar" | "Head"
  /** Whether it stands beside the work, where every line counts. */
  dense?: boolean
  /** Whether the chosen row stays in view while it changes. */
  follow?: RefObject<boolean>
  /** Whether rows stand beside each other as pictures. */
  pictures?: boolean
  /** Whether the names of rows are sentences, so that they take two lines beside the work, and as many as they need in it. */
  long?: boolean
  /** What the rows are compared by, each at its own place. */
  columns?: readonly RowColumn[]
  /** Whether it is the value of a `Field`. */
  field?: boolean
  /** What is wrong with that value, and the element that says it. */
  error?: string
  errorId?: string
}
/** Dialogs, popovers and menus give their content an empty one. */
export const Bias = createContext<BiasOf>({})
export const useBias = () => useContext(Bias)

/** A field among properties is plain text until the pointer or the caret is on it. */
export const flatField =
  "-mx-2 w-[calc(100%+1rem)] rounded-lg border-transparent bg-transparent px-2 hover:border-transparent hover:bg-muted focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0"
/** A value that cannot stay as it is. */
export const wrongField = "aria-invalid:border-warning! aria-invalid:placeholder:text-warning"
