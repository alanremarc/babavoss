// What a page of a baba is written with: its connection to the baba, and to the settings of its skill. No dependencies

import type { BabaScreen, SkillSettingsBridge } from "../contracts/index.ts"
import { getScope } from "../core/global-scope.ts"

export type { ActAnswer, BabaScreen, ViewAnswer, ViewChange } from "../contracts/index.ts"

export function getBabaId(): string | undefined {
  return getScope().__BABA_ID
}

/** Whether the page shows the baba or the settings of its skill. */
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

/** The settings of this page's skill, in every layer. */
export function connectSkillSettings(): SkillSettingsBridge {
  const settings = getScope().__babaSkillSettings

  if (!settings) {
    throw new Error("window.__babaSkillSettings is not there: this page was not served by a voss")
  }

  return settings
}
