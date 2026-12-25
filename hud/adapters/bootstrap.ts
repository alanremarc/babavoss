// Bootstrap adapter: reads what the daemon put on the page as `window.__BABAVOSS_HUD__`, with a default for each gap

import { DEFAULT_SETTINGS, isAppearanceMode } from "../contracts/index.ts"
import type { HudBootstrap, Settings } from "../contracts/index.ts"

declare global {
  interface Window {
    readonly __BABAVOSS_HUD__?: unknown
  }
}

const DEFAULT_PORT = 7777

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {}
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined
}

function settingsOf(value: unknown): Settings {
  const { appearance, showStrip } = recordOf(value)

  return {
    appearance: isAppearanceMode(appearance) ? appearance : DEFAULT_SETTINGS.appearance,
    showStrip: typeof showStrip === "boolean" ? showStrip : DEFAULT_SETTINGS.showStrip,
  }
}

export function parseBootstrap(value: unknown, pagePort?: number): HudBootstrap {
  const raw = recordOf(value)
  const token = textOf(raw.token)
  const initialWorkdir = textOf(raw.initialWorkdir)

  return {
    port: typeof raw.port === "number" && raw.port > 0 ? raw.port : pagePort || DEFAULT_PORT,
    version: textOf(raw.version) ?? "dev",
    machineName: textOf(raw.machineName) ?? "This machine",
    settings: settingsOf(raw.settings),
    ...(token ? { token } : {}),
    ...(initialWorkdir ? { initialWorkdir } : {}),
  }
}

export function readBootstrap(): HudBootstrap {
  return parseBootstrap(window.__BABAVOSS_HUD__, Number(location.port))
}
