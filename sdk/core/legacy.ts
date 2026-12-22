// Names `babavoss/core` had before babas: tasks were `surfaces`, and actions were `handles`

import type { ActContext, ActResult, ShownView, SurfaceGlobal, ViewSnapshot } from "../contracts/index.ts"
import { defineBlueprint } from "./story.ts"

/** Reads a view in either shape. The answer has `actions`, and `handles` as the same list that no comparison sees. */
export function withActions(view: ViewSnapshot): ShownView {
  const { handles, ...rest } = view as Partial<ShownView> & ViewSnapshot
  const shown = { ...rest, actions: view.actions ?? handles ?? [] }

  return Object.defineProperty(shown, "handles", { value: shown.actions, enumerable: false }) as unknown as ShownView
}

/** @deprecated Use `BlueprintSpec`. */
export interface DefineSurfaceSpec<TState> {
  readonly initial: () => TState
  readonly view: (state: Readonly<TState>, route: string) => ViewSnapshot | Promise<ViewSnapshot>
  readonly act: (state: TState, handle: string, payload: unknown, context?: ActContext) => ActResult | Promise<ActResult>
  readonly load?: (snapshot: unknown) => TState
  readonly enforceOfferedHandles?: boolean
}

/** @deprecated Use `defineBlueprint`. */
export function defineSurface<TState>(spec: DefineSurfaceSpec<TState>): SurfaceGlobal {
  const { enforceOfferedHandles, view, ...rest } = spec

  return defineBlueprint<TState>({
    ...rest,
    view: async (state, route) => withActions(await view(state, route)),
    ...(enforceOfferedHandles !== undefined ? { enforceOfferedActions: enforceOfferedHandles } : {}),
  })
}
