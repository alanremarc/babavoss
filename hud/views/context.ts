// What the shell shares with every view: the daemon's data, the places, navigation, and the actions on a session

import { createContext, useContext } from "react"
import type { HudApiClient } from "../adapters/http.ts"
import type { HudBootstrap, SessionSummary } from "../contracts/index.ts"
import type { Place } from "../core/places.ts"
import type { HudData } from "./use-hud-data.ts"
import type { Navigate } from "./use-route.ts"

export interface SessionActions {
  readonly open: (session: SessionSummary) => void
  /** Starts a session of a program in a place and opens it. */
  readonly start: (skill: string, place: Place) => Promise<void>
  readonly rename: (session: SessionSummary, name: string) => Promise<boolean>
  readonly undo: (session: SessionSummary) => Promise<void>
  readonly fork: (session: SessionSummary) => Promise<void>
  readonly reset: (session: SessionSummary) => Promise<void>
  readonly reload: (session: SessionSummary) => Promise<void>
  readonly exportJson: (session: SessionSummary) => Promise<void>
  /** Takes it off the lists. Opening it puts it back. */
  readonly close: (session: SessionSummary) => Promise<void>
  /** Deletes at once, and offers to bring it back. */
  readonly remove: (session: SessionSummary) => Promise<void>
  readonly restore: (sessionId: string, options?: { readonly isOpened?: boolean }) => Promise<void>
}

export interface Hud {
  readonly client: HudApiClient
  readonly bootstrap: HudBootstrap
  readonly data: HudData
  readonly places: readonly Place[]
  readonly placeOf: (session: SessionSummary) => Place | undefined
  readonly navigate: Navigate
  readonly actions: SessionActions
  /** Session ids, the last used first. */
  readonly recent: readonly string[]
  /** Ids of the sessions that changed since this browser showed them. */
  readonly unseen: ReadonlySet<string>
  /** Opens home at a place, or at the one in view. */
  readonly openHome: (placeKey?: string, options?: { readonly showsAll?: boolean }) => void
  /** The key that opens home, as this platform writes it. */
  readonly shortcut: string
  /** Awaits work and tells the person when it fails. Resolves to whether it went well. */
  readonly attempt: (work: () => Promise<unknown>) => Promise<boolean>
}

export const HudContext = createContext<Hud | null>(null)

export function useHud(): Hud {
  const hud = useContext(HudContext)
  if (!hud) throw new Error("useHud needs a HudContext above it")

  return hud
}
