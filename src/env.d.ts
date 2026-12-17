// Ambient browser global declarations for Surface OS Skill VMs

import type { HostCapabilityClient, SurfaceGlobal } from "./contracts/surface.ts"

declare global {
  interface Window {
    __SURFACE_HEADLESS?: boolean
    __SURFACE_RPC_URL?: string
    __SURFACE_LAUNCH_TOKEN?: string
    __SURFACE_SKILL?: string
    __SURFACE_SESSION?: string
    __surface?: SurfaceGlobal
    __surfaceHost?: HostCapabilityClient
  }

  var __SURFACE_HEADLESS: boolean | undefined
  var __SURFACE_RPC_URL: string | undefined
  var __SURFACE_LAUNCH_TOKEN: string | undefined
  var __SURFACE_SKILL: string | undefined
  var __SURFACE_SESSION: string | undefined
  var __surface: SurfaceGlobal | undefined
  var __surfaceHost: HostCapabilityClient | undefined
}

export {}
