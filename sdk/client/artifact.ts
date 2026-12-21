// Artifact page bridge: gives a skill's unchanged ui.js its window.__surfaceBridge over Claude's `mcp` capability and `baba mcp`

import { ERROR_CODES } from "../contracts/index.ts"
import type {
  ApiPersonActResponse,
  ApiPersonViewResponse,
  ApiPersonWaitResponse,
  HostCapabilityClient,
  SurfaceErrorShape,
} from "../contracts/index.ts"
import type {
  PersonActResponse,
  PersonViewResponse,
  RoleChangeEvent,
  SurfaceBridgeClient,
  ViewPushEvent,
} from "./index.ts"

export const ARTIFACT_TOOLS = ["page_view", "page_act", "page_wait"] as const

export type ArtifactTool = (typeof ARTIFACT_TOOLS)[number]

export type CallArtifactTool = (tool: ArtifactTool, input: Record<string, unknown>) => Promise<unknown>

export type ArtifactConnection =
  | { readonly state: "connecting" }
  | { readonly state: "live" }
  | { readonly state: "lost"; readonly code: string; readonly message: string }

export interface ArtifactBridgeOptions {
  readonly pageId: string
  readonly call: CallArtifactTool
  readonly onConnection?: (connection: ArtifactConnection) => void
  readonly retryMs?: number
}

export type ArtifactBridge = Omit<SurfaceBridgeClient, "close"> & {
  readonly close: () => void
}

const MAX_RETRY_MS = 30_000

function describeFailure(err: unknown): { code: string; message: string } {
  const shape = (err ?? {}) as { code?: unknown; message?: unknown }

  return {
    code: typeof shape.code === "string" ? shape.code : "unknown",
    message: typeof shape.message === "string" ? shape.message : String(err),
  }
}

function deniedHost(): HostCapabilityClient {
  const deny = async (): Promise<never> => {
    const shape: SurfaceErrorShape = {
      code: ERROR_CODES.E_CAPABILITY_DENIED,
      message: "An artifact page has no host access; call the host from surface.ts, which runs in BabaVoss",
    }
    throw Object.assign(new Error(shape.message), { shape })
  }

  return { fs: { read: deny, write: deny, watch: deny }, exec: deny, net: deny }
}

export function createArtifactBridge(options: ArtifactBridgeOptions): ArtifactBridge {
  const { pageId, call, onConnection, retryMs = 1_000 } = options
  const viewListeners = new Set<(event: ViewPushEvent) => void>()
  let position: { gen: number; seq: number } | null = null
  let route = "/"
  let closed = false
  let following = false

  function accept(next: { gen: number; seq: number; view?: ViewPushEvent["view"] }): void {
    if (closed) {
      return
    }
    position = { gen: next.gen, seq: next.seq }
    if (next.view) {
      for (const listener of viewListeners) {
        listener({ gen: next.gen, view: next.view })
      }
    }
  }

  async function follow(): Promise<void> {
    if (following) {
      return
    }
    following = true
    let delay = retryMs

    while (!closed) {
      const from: { gen: number; seq: number } | null = position

      try {
        if (from) {
          const next = (await call("page_wait", { pageId, route, ...from })) as ApiPersonWaitResponse
          // An act or a view that answered during the wait is newer than what the wait saw.
          if (next.changed && position === from) {
            accept(next)
          }
        } else {
          accept((await call("page_view", { pageId, route })) as ApiPersonViewResponse)
        }
        delay = retryMs
        if (!closed) {
          onConnection?.({ state: "live" })
        }
      } catch (err) {
        if (closed) {
          break
        }
        // The daemon may have come back with another state, so read the page afresh after any gap.
        position = null
        onConnection?.({ state: "lost", ...describeFailure(err) })
        await new Promise((resolve) => setTimeout(resolve, delay))
        delay = Math.min(delay * 2, MAX_RETRY_MS)
      }
    }
  }

  return {
    // There is no lease to take from an artifact: every act runs in the page BabaVoss holds.
    role: "leader",
    get gen(): number {
      return position?.gen ?? 0
    },
    host: deniedHost(),
    async view(nextRoute = "/"): Promise<PersonViewResponse> {
      route = nextRoute
      onConnection?.({ state: "connecting" })
      try {
        const res = (await call("page_view", { pageId, route })) as ApiPersonViewResponse
        accept(res)
        onConnection?.({ state: "live" })

        return { gen: res.gen, view: res.view }
      } catch (err) {
        onConnection?.({ state: "lost", ...describeFailure(err) })
        throw err
      } finally {
        void follow()
      }
    },
    async act(handle: string, payload?: unknown, actRoute = "/"): Promise<PersonActResponse> {
      const res = (await call("page_act", {
        pageId,
        route: actRoute,
        handle,
        ...(payload === undefined ? {} : { payload }),
      }).catch((err: unknown) => {
        // Skills fire acts without waiting for them, so a lost one has to show here.
        onConnection?.({ state: "lost", ...describeFailure(err) })
        throw err
      })) as ApiPersonActResponse
      // Two quick acts can answer out of order; the later one has the higher gen.
      if (res.result.ok && res.gen >= (position?.gen ?? 0)) {
        accept(res)
      }

      return { gen: res.gen, result: res.result, ...(res.view ? { view: res.view } : {}) }
    },
    subscribe(listener): () => void {
      viewListeners.add(listener)

      return () => viewListeners.delete(listener)
    },
    onRoleChange(_listener: (event: RoleChangeEvent) => void): () => void {
      return () => {}
    },
    stealLease(): void {},
    close(): void {
      closed = true
    },
  }
}
