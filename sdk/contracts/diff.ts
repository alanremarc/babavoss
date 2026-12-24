// Per-route net-diff and optimistic concurrency view/response contracts

import type { ActionDescriptor, BabaView } from "./firmware.ts"

export type FactChangeKind = "added" | "changed" | "removed"

export interface FactChange {
  readonly key: string
  readonly kind: FactChangeKind
  readonly before?: unknown
  readonly after?: unknown
}

export interface ActionDiff {
  readonly added: readonly ActionDescriptor[]
  readonly removed: readonly string[]
  readonly changed: readonly ActionDescriptor[]
}

export interface LinkDiff {
  readonly added: readonly string[]
  readonly removed: readonly string[]
}

/** One part of a view's text that reads differently now. `said` is the part whole, with its actions. */
export interface TextChange {
  readonly key: string
  readonly kind: FactChangeKind
  readonly said?: string
}

export interface ViewDiff {
  readonly route: string
  readonly titleChanged?: { readonly before: string; readonly after: string }
  /** The view is told in text: `text` holds what changed, and `facts` and `actions` stay empty. */
  readonly told?: boolean
  readonly text?: readonly TextChange[]
  readonly facts: readonly FactChange[]
  readonly actions: ActionDiff
  readonly links: LinkDiff
  readonly empty: boolean
}

export interface RouteCursor {
  readonly route: string
  readonly lastGen: number
  readonly lastView: BabaView
}

export interface ViewReadFull {
  readonly kind: "full"
  readonly gen: number
  readonly view: BabaView
}

export interface ViewReadDiff {
  readonly kind: "diff"
  readonly fromGen: number
  readonly gen: number
  readonly diff: ViewDiff
}

export interface ViewReadUnchanged {
  readonly kind: "unchanged"
  readonly gen: number
  readonly route: string
}

export type ViewReadResult = ViewReadFull | ViewReadDiff | ViewReadUnchanged
