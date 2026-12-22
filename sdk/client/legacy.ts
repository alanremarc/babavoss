// Names `babavoss/client` had before babas: tasks were `surfaces`, and actions were `handles`

import type { ActResult, BabaProgram, BabaView, HostCapabilityClient, ShownView, SurfaceGlobal } from "../contracts/index.ts"
import { connectBaba, getBabaId, getBabaView, getHost, registerBaba, type ConnectBabaOptions } from "./index.ts"

/** @deprecated A page no longer runs the program, so it has no role. */
export type LeaseRole = "leader" | "follower"

/** @deprecated A page no longer runs the program, so it has no role. */
export type SurfaceLeaseRole = LeaseRole

/** @deprecated A page no longer runs the program, so its role never changes. */
export interface RoleChangeEvent {
  readonly role: LeaseRole
  readonly gen: number
}

/** @deprecated Use `ConnectBabaOptions`. */
export interface ConnectSurfaceOptions extends ConnectBabaOptions {
  readonly surface?: SurfaceGlobal
  readonly role?: "browser" | "headless"
  readonly steal?: boolean
}

/** @deprecated Use `BabaBridge`. Its views carry `handles` beside `actions`. */
export interface SurfaceBridgeClient {
  readonly role: LeaseRole
  readonly gen: number
  readonly host: HostCapabilityClient
  view(route?: string): Promise<{ readonly gen: number; readonly view: ShownView }>
  act(handle: string, payload?: unknown, route?: string): Promise<{ readonly gen: number; readonly result: ActResult; readonly view?: ShownView }>
  subscribe(listener: (event: { readonly gen: number; readonly view: ShownView }) => void): () => void
  onRoleChange(listener: (event: RoleChangeEvent) => void): () => void
  stealLease(): void
  close?(): void
}

/** The same view, with its actions also listed as `handles`. */
export function withHandles(view: BabaView): ShownView {
  return "handles" in view ? (view as ShownView) : Object.assign(view, { handles: view.actions })
}

/** @deprecated Use `getBabaId`. */
export const getTaskId = getBabaId

/** @deprecated Use `getBabaView`. */
export const getSurfaceView = getBabaView

/** @deprecated Use `registerBaba`. */
export function registerSurface<T extends SurfaceGlobal>(surface: T): T {
  registerBaba(surface as unknown as BabaProgram) // the host reads `handles` as actions

  return surface
}

/** @deprecated Use `connectBaba`, and `registerBaba` for the program. */
export function connectSurface({ surface, url }: ConnectSurfaceOptions = {}): SurfaceBridgeClient {
  if (surface) {
    registerSurface(surface)
  }
  const bridge = connectBaba(url ? { url } : {})

  return {
    role: "leader",
    get gen(): number {
      return bridge.gen
    },
    get host(): HostCapabilityClient {
      return getHost()
    },
    view: async (route) => {
      const res = await bridge.view(route)

      return { ...res, view: withHandles(res.view) }
    },
    act: async (handle, payload, route) => {
      const { view, ...res } = await bridge.act(handle, payload, route)

      return { ...res, ...(view ? { view: withHandles(view) } : {}) }
    },
    subscribe: (listener) => bridge.subscribe((event) => listener({ ...event, view: withHandles(event.view) })),
    onRoleChange: () => () => {},
    stealLease: () => {},
    close: () => bridge.close?.(),
  }
}
