// What a program is written with: `registerBaba` gives it to the voss, `getHost` reaches outside, `defineBlueprint` keeps its state

import type { ActContext, ActResult, BabaProgram, BabaView, Host } from "../contracts/index.ts"
import { getScope } from "./global-scope.ts"
import { cloneJson, withActions } from "./json.ts"

/** Sets `window.__baba`: the program the voss runs. */
export function registerBaba<T extends BabaProgram>(program: T): T {
  getScope().__baba = program

  return program
}

/** What a program calls when it reaches for anything outside itself. */
export function getHost(): Host {
  const host = getScope().__babaHost

  if (!host) {
    throw new Error("window.__babaHost is not there: this code is not the program of a baba")
  }

  return host
}

export interface BlueprintSpec<TState> {
  readonly initial: () => TState
  readonly view: (state: Readonly<TState>, route: string) => BabaView | Promise<BabaView>
  /** Tells a view in words for an agent. It gets the view alone, never the state. */
  readonly text?: BabaProgram["text"]
  readonly act: (
    state: TState,
    action: string,
    payload: unknown,
    context?: ActContext,
  ) => ActResult | Promise<ActResult>
  /** Turns what `dump` gave into a state, or throws to refuse it. */
  readonly load?: (state: unknown) => TState
  /** The blueprint's own rule for the name and the avatar of a new baba. */
  readonly birth?: BabaProgram["birth"]
  readonly enforceOfferedActions?: boolean
}

export function defineBlueprint<TState>(spec: BlueprintSpec<TState>): BabaProgram {
  let state = spec.initial()

  return {
    async view(route: string): Promise<BabaView> {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`

      return spec.view(state, normalizedRoute)
    },

    async act(action: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      if (spec.enforceOfferedActions) {
        const { actions } = withActions(await spec.view(state, context?.route ?? "/"))

        if (!actions.some((offered) => offered.name === action)) {
          return { ok: false, status: 422, reason: `action "${action}" is not offered in current state` }
        }
      }

      const before = cloneJson(state)
      const result = await spec.act(state, action, payload, context)

      if (!result.ok) {
        state = before
      }

      return result
    },

    dump(): unknown {
      return cloneJson(state)
    },

    load(saved: unknown): void {
      state = spec.load ? spec.load(cloneJson(saved)) : cloneJson(saved as TState)
    },

    ...(spec.text ? { text: spec.text } : {}),
    ...(spec.birth ? { birth: spec.birth } : {}),
  }
}
