// The registered babas and personal records that appear together in the library.
export const HOME_ID = "voss/home"

export interface Baba {
  path: string
  id: string
  title: string
  detail?: string
  folder?: string
  project?: string
  observer?: boolean
  views?: readonly { title: string; query: string }[]
}
interface Signal {
  key: string
  reason: string
  url: string
}
interface Entry {
  title: string
}
interface Row<T> {
  key: string
  stamp: number
  value: T
}
export type LibraryRecord =
  | (Row<Entry> & { kind: "bookmark" | "visit" })
  | (Row<{ title: string; attention: Signal[] }> & { kind: "observation" | "seen" })
  | (Row<string> & { kind: "stale" })
