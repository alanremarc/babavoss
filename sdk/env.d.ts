// What the voss sets on `window` in a baba's page and in its VM, for the TypeScript of this repository

import type { BabaBootstrapEnv, BabaFirmware, Host, ToolSettingsBridge } from "./contracts/index.ts"

declare global {
  interface Window extends BabaBootstrapEnv {}

  var __BABA_ID: string | undefined
  var __BABA_TOOL: string | undefined
  var __BABA_PAGE: "screen" | "settings" | undefined
  var __baba: BabaFirmware | undefined
  var __babaHost: Host | undefined
  var __babaToolSettings: ToolSettingsBridge | undefined
}

export {}
