// Ambient browser global declarations for Baba Studio Page VMs

import type { LayeredSkillSettingsSnapshot } from "./contracts/settings.ts"
import type { HostCapabilityClient, SkillSettingsBridge, SurfaceGlobal } from "./contracts/surface.ts"

declare global {
  interface Window {
    __SURFACE_HEADLESS?: boolean
    __SURFACE_VIEW?: "ui" | "settings"
    __SURFACE_RPC_URL?: string
    __SURFACE_LAUNCH_TOKEN?: string
    __SURFACE_SKILL?: string
    __SURFACE_PAGE_ID?: string
    __SURFACE_SKILL_SETTINGS?: LayeredSkillSettingsSnapshot | null
    __surface?: SurfaceGlobal
    __surfaceHost?: HostCapabilityClient
    __surfaceSkillSettings?: SkillSettingsBridge
  }

  var __SURFACE_HEADLESS: boolean | undefined
  var __SURFACE_VIEW: "ui" | "settings" | undefined
  var __SURFACE_RPC_URL: string | undefined
  var __SURFACE_LAUNCH_TOKEN: string | undefined
  var __SURFACE_SKILL: string | undefined
  var __SURFACE_PAGE_ID: string | undefined
  var __SURFACE_SKILL_SETTINGS: LayeredSkillSettingsSnapshot | null | undefined
  var __surface: SurfaceGlobal | undefined
  var __surfaceHost: HostCapabilityClient | undefined
  var __surfaceSkillSettings: SkillSettingsBridge | undefined
}

export {}
