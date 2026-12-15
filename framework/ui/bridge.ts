// Same-origin postMessage bridge protocol between the Host (parent) and embedded surface iframes (children).
// Keeps theme, conventions, the session's face hues, active route, connection state, SSE changes, edit-mode inspection, shortcuts, notifications, and confirmations synchronized.
import type { InspectorSnapshot } from "../kit/inspector.ts"
import type { BridgeAppearance, Conventions } from "./conventions.ts"
import type { ConfirmOptions } from "./modals.ts"
import type { NotificationInput } from "./notifications.ts"

export const BRIDGE_VERSION = 1 as const

export type { BridgeAppearance }

export type ParentMessage =
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "sync"
      address: string
      surface: string
      route: string
      active: boolean
      appearance: BridgeAppearance
      conventions: Conventions
      /** The hue of each member's face in the session, so a surface draws a name as the rail does. */
      faces?: Record<string, number>
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "change"
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "connection"
      connected: boolean
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "confirm-result"
      requestId: string
      confirmed: boolean
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "inspect-mode"
      active: boolean
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "inspect-request"
    }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "inspector-control"
      widgetId: string
      controlId: string
      value?: string | boolean
    }

export type ChildMessage =
  | { babaBridge: typeof BRIDGE_VERSION; kind: "ready" }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "navigate"; route: string }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "notify"; input: NotificationInput }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "confirm"; requestId: string; options: ConfirmOptions }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "open"; surface: string }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "go"; at: string }
  | { babaBridge: typeof BRIDGE_VERSION; kind: "inspectors"; widgets: InspectorSnapshot[] }
  | {
      babaBridge: typeof BRIDGE_VERSION
      kind: "shortcut"
      key: string
      code: string
      metaKey: boolean
      ctrlKey: boolean
      altKey: boolean
      shiftKey: boolean
    }

export const isParentMessage = (data: unknown): data is ParentMessage =>
  !!data &&
  typeof data === "object" &&
  (data as { babaBridge?: unknown }).babaBridge === BRIDGE_VERSION &&
  typeof (data as { kind?: unknown }).kind === "string"

export const isChildMessage = (data: unknown): data is ChildMessage =>
  !!data &&
  typeof data === "object" &&
  (data as { babaBridge?: unknown }).babaBridge === BRIDGE_VERSION &&
  typeof (data as { kind?: unknown }).kind === "string"
