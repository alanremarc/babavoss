// What rows are compared by, and the order that a click on a head asks for.

export interface RowColumn {
  /** Its name in the `cells` of a row and in `sort`. */
  id: string
  title: string
  /** A CSS width. By default it fits a short number. The first column takes what is left. */
  width?: string
  /** For words. Numbers stand at the end, so that they can be read down. */
  align?: "start"
  /** Keeps it where there is no room for all of them. */
  keep?: boolean
  /** Leaves it out of the sorting. */
  unsorted?: boolean
}

export const sortOf = (sort = "") => ({ by: sort.replace(/^-/, ""), down: sort.startsWith("-") })

/** A second click turns the order. Words start at the first letter, numbers at the largest. */
export function nextSort(columns: readonly RowColumn[], sort: string | undefined, id: string) {
  const now = sortOf(sort)
  const at = columns.findIndex((column) => column.id === id)
  const down = now.by === id ? !now.down : at > 0 && columns[at]!.align !== "start"
  return (down ? "-" : "") + id
}
