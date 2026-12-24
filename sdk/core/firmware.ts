// What firmware is written with: `registerBaba` gives it to the voss, `getHost` reaches outside, `defineFirmware` keeps its state

import type { About, ActContext, ActResult, BabaFirmware, BabaView, Found, Host } from "../contracts/index.ts"
import { getScope } from "./global-scope.ts"
import { cloneJson, withActions } from "./json.ts"

/** Sets `window.__baba`: the firmware the voss runs. */
export function registerBaba<T extends BabaFirmware>(firmware: T): T {
  getScope().__baba = firmware

  return firmware
}

/** What firmware calls when it reaches for anything outside itself. */
export function getHost(): Host {
  const host = getScope().__babaHost

  if (!host) {
    throw new Error("window.__babaHost is not there: this code is not the firmware of a baba")
  }

  return host
}

export interface FirmwareSpec<TState> {
  /** The form of the body this firmware writes, by name and number: "canvas/1". */
  readonly form: string
  /** What the firmware is called, and what a baba of it is for. */
  readonly about: About
  /** Returns the state to run with: the first one when `found` is null, or the one found. Throws to refuse it. */
  readonly boot: (found: Found | null) => TState
  readonly view: (state: Readonly<TState>, route: string) => BabaView | Promise<BabaView>
  /** Tells a view in words for an agent. It gets the view alone, never the state. */
  readonly text?: BabaFirmware["text"]
  readonly act: (
    state: TState,
    action: string,
    payload: unknown,
    context?: ActContext,
  ) => ActResult | Promise<ActResult>
  /** The firmware's own rule for the name and the avatar of a new baba. */
  readonly birth?: BabaFirmware["birth"]
  readonly enforceOfferedActions?: boolean
}

export function defineFirmware<TState>(spec: FirmwareSpec<TState>): BabaFirmware {
  let current: { state: TState } | null = null
  const booted = (): { state: TState } => {
    if (!current) {
      throw new Error("this firmware has no state yet: the host must boot it first")
    }

    return current
  }

  return {
    form: spec.form,
    about: spec.about,

    boot(found: Found | null): void {
      current = { state: spec.boot(cloneJson(found)) }
    },

    async view(route: string): Promise<BabaView> {
      const normalizedRoute = route.startsWith("/") ? route : `/${route}`

      return spec.view(booted().state, normalizedRoute)
    },

    async act(action: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      const run = booted()

      if (spec.enforceOfferedActions) {
        const { actions } = withActions(await spec.view(run.state, context?.route ?? "/"))

        if (!actions.some((offered) => offered.name === action)) {
          return { ok: false, status: 422, reason: `action "${action}" is not offered in current state` }
        }
      }

      const before = cloneJson(run.state)
      const result = await spec.act(run.state, action, payload, context)

      if (!result.ok) {
        run.state = before
      }

      return result
    },

    dump(): unknown {
      return cloneJson(booted().state)
    },

    ...(spec.text ? { text: spec.text } : {}),
    ...(spec.birth ? { birth: spec.birth } : {}),
  }
}
