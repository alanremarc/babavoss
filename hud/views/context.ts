// What the shell shares with every view: the daemon's data, navigation, and the actions on a session

import { createContext, useContext } from "react"
import type { HudApiClient } from "../adapters/http.ts"
import type { HudBootstrap, SessionSummary, SkillSummary } from "../contracts/index.ts"
import type { HudData } from "./use-hud-data.ts"
import type { Navigate } from "./use-route.ts"

export interface SessionActions {
  readonly open: (session: SessionSummary) => void
  readonly create: (skill: SkillSummary, workdir: string | undefined) => Promise<void>
  readonly rename: (session: SessionSummary, name: string) => Promise<boolean>
  readonly undo: (session: SessionSummary) => Promise<void>
  readonly fork: (session: SessionSummary) => Promise<void>
  readonly reset: (session: SessionSummary) => Promise<void>
  readonly reload: (session: SessionSummary) => Promise<void>
  readonly exportJson: (session: SessionSummary) => Promise<void>
}

export interface Hud {
  readonly client: HudApiClient
  readonly bootstrap: HudBootstrap
  readonly data: HudData
  readonly navigate: Navigate
  readonly actions: SessionActions
  /** Session ids, the newest first. */
  readonly recent: readonly string[]
  readonly openPalette: () => void
  /** The palette key, as this platform writes it. */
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
