// Ambient browser global declarations for Baba Studio Baba VMs

import type { LayeredSkillSettingsSnapshot } from "./contracts/settings.ts"
import type { HostCapabilityClient, SkillSettingsBridge, BabaProgram } from "./contracts/blueprint.ts"

declare global {
  interface Window {
    __BABA_HEADLESS?: boolean
    __BABA_VIEW?: "ui" | "settings"
    __BABA_RPC_URL?: string
    __BABA_LAUNCH_TOKEN?: string
    __BABA_SKILL?: string
    __BABA_ID?: string
    __BABA_SKILL_SETTINGS?: LayeredSkillSettingsSnapshot | null
    __baba?: BabaProgram
    __babaHost?: HostCapabilityClient
    __babaSkillSettings?: SkillSettingsBridge
  }

  var __BABA_HEADLESS: boolean | undefined
  var __BABA_VIEW: "ui" | "settings" | undefined
  var __BABA_RPC_URL: string | undefined
  var __BABA_LAUNCH_TOKEN: string | undefined
  var __BABA_SKILL: string | undefined
  var __BABA_ID: string | undefined
  var __BABA_SKILL_SETTINGS: LayeredSkillSettingsSnapshot | null | undefined
  var __baba: BabaProgram | undefined
  var __babaHost: HostCapabilityClient | undefined
  var __babaSkillSettings: SkillSettingsBridge | undefined
}

export {}
