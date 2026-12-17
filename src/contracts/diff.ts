// Per-route net-diff and optimistic concurrency view/response contracts

import type { HandleDescriptor, ViewSnapshot } from "./surface.ts"

export type FactChangeKind = "added" | "changed" | "removed"

export interface FactChange {
  readonly key: string
  readonly kind: FactChangeKind
  readonly before?: unknown
  readonly after?: unknown
}

export interface HandleDiff {
  readonly added: readonly HandleDescriptor[]
  readonly removed: readonly string[]
  readonly changed: readonly HandleDescriptor[]
}

export interface LinkDiff {
  readonly added: readonly string[]
  readonly removed: readonly string[]
}

export interface ViewDiff {
  readonly route: string
  readonly titleChanged?: { readonly before: string; readonly after: string }
  readonly facts: readonly FactChange[]
  readonly handles: HandleDiff
  readonly links: LinkDiff
  readonly empty: boolean
}

export interface RouteCursor {
  readonly route: string
  readonly lastGen: number
  readonly lastView: ViewSnapshot
}

export interface ViewReadFull {
  readonly kind: "full"
  readonly gen: number
  readonly view: ViewSnapshot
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
