// What a page of a baba is written with: its connection to the baba, and to the settings of its tool. No dependencies

import type { BabaScreen, ToolSettingsBridge } from "../contracts/index.ts"
import { getScope } from "../core/global-scope.ts"

export type { ActAnswer, BabaScreen, ViewAnswer, ViewChange } from "../contracts/index.ts"

export function getBabaId(): string | undefined {
  return getScope().__BABA_ID
}

/** Whether the page shows the baba or the settings of its tool. */
export function getPageKind(): "screen" | "settings" {
  return getScope().__BABA_PAGE === "settings" ? "settings" : "screen"
}

/** The connection of this page to its baba, which the voss puts into every page it serves. */
export function connectBaba(): BabaScreen {
  const screen = getScope().__babaScreen

  if (!screen) {
    throw new Error("window.__babaScreen is not there: this page was not served by a voss")
  }

  return {
    get gen(): number {
      return screen.gen
    },
    view: (route = "/") => screen.view(route),
    act: (action, payload, route = "/") => screen.act(action, payload, route),
    subscribe: (listener) => screen.subscribe(listener),
  }
}

/** What the person set for this page's tool. */
export function connectToolSettings(): ToolSettingsBridge {
  const settings = getScope().__babaToolSettings

  if (!settings) {
    throw new Error("window.__babaToolSettings is not there: this page was not served by a voss")
  }

  return settings
}
