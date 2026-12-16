// Inspector port registry for custom surface widgets: any custom component that clicks into a layout slot calls
// `useInspector(...)` to expose a concise, live bird's-eye summary, key facts, related handles, and optional
// interactive controls to the Shell's Edit Mode sidebar. Unmounting automatically removes the widget's port so the
// sidebar always mirrors exactly what is shown on screen. Imports no shell.
import { useEffect, useRef } from "react"

export type InspectorRect = {
  x: number
  y: number
  width: number
  height: number
}

export type InspectorStatus = "ok" | "warn" | "error"

export type InspectorControl =
  | { id: string; kind: "action"; label: string; tone?: "default" | "destructive"; disabled?: boolean }
  | { id: string; kind: "toggle"; label: string; value: boolean; hint?: string; disabled?: boolean }
  | {
      id: string
      kind: "select"
      label: string
      value: string
      options: readonly { value: string; label: string }[]
      hint?: string
      disabled?: boolean
    }

export type InspectorPort = {
  /** Stable identifier for this widget instance (e.g. "canvas-stage"). */
  id: string
  /** Short 2–3 word widget name (e.g. "Studio Wall", "File Reader"). */
  name: string
  /** Optional layout slot locator (e.g. "frame/canvas", "content/viewer"). */
  slot?: string
  /** Optional status tone dot when this widget has a notable condition (e.g. warn on overlaps, error on read failure). */
  status?: InspectorStatus
  /** Optional one-line summary of what this widget currently shows (omit if name + facts already say it). */
  summary?: string
  /** Compact, high-signal scalar metrics (prefer 2–4 short key/value pairs; never duplicate summary). */
  facts?: Record<string, string | number | boolean>
  /** Optional surface handle names specifically tied to this widget (omit when the Overview Handles section suffices). */
  handles?: string[]
  /** High-leverage authoring, lens, diagnostic, or recovery controls (Settings first, Actions grouped below). */
  controls?: InspectorControl[]
  /** Optional DOM element for highlighting this widget's bounds on hover in Edit Mode. */
  element?: HTMLElement | null
}

export type InspectorSnapshot = Omit<InspectorPort, "element"> & {
  rect?: InspectorRect
}

export type InspectorControlHandler = (controlId: string, value?: string | boolean) => void

type Entry = {
  port: InspectorPort
  onControl?: InspectorControlHandler
  order: number
}

const entries = new Map<string, Entry>()
const listeners = new Set<() => void>()
let seq = 1

const emit = () => {
  for (const fn of listeners) fn()
}

const rectOf = (el: HTMLElement | null | undefined): InspectorRect | undefined => {
  if (!el || typeof el.getBoundingClientRect !== "function") return undefined
  const r = el.getBoundingClientRect()

  if (r.width === 0 && r.height === 0) return undefined

  return {
    x: Math.round(r.x),
    y: Math.round(r.y),
    width: Math.round(r.width),
    height: Math.round(r.height),
  }
}

/** Registers or updates a widget inspector port; returns an unregister cleanup function. */
export function registerInspector(port: InspectorPort, onControl?: InspectorControlHandler): () => void {
  const prev = entries.get(port.id)

  entries.set(port.id, { port, onControl, order: prev?.order ?? seq++ })
  emit()

  return () => {
    if (entries.get(port.id)?.port === port) {
      entries.delete(port.id)
      emit()
    }
  }
}

/** Removes a widget inspector port by id. */
export function unregisterInspector(id: string): void {
  if (!entries.delete(id)) return
  emit()
}

/** Captures a serializable bird's-eye snapshot of all currently mounted widget inspector ports. */
export function snapshotInspectors(): InspectorSnapshot[] {
  return [...entries.values()]
    .sort((a, b) => a.order - b.order)
    .map(({ port }) => {
      const { element, ...rest } = port
      const rect = rectOf(element)

      return { ...rest, ...(rect && { rect }) }
    })
}

/** Subscribes to mount, update, and unmount changes across active widget inspector ports. */
export function subscribeInspectors(listener: () => void): () => void {
  listeners.add(listener)

  return () => void listeners.delete(listener)
}

/** Dispatches a declarative inspector control interaction back to the mounted custom widget. */
export function invokeInspectorControl(widgetId: string, controlId: string, value?: string | boolean): boolean {
  const entry = entries.get(widgetId)

  if (!entry?.onControl) return false
  entry.onControl(controlId, value)
  emit()

  return true
}

/** Computes a stable change-detection signature for a widget inspector port. */
export function inspectorSignature(port: InspectorPort | undefined): string {
  if (!port) return ""

  return JSON.stringify({
    id: port.id,
    name: port.name,
    slot: port.slot,
    status: port.status,
    summary: port.summary,
    facts: port.facts,
    handles: port.handles,
    controls: port.controls,
  })
}

/** Normalizes a widget inspector port before storing it in the registry. */
export function normalizeInspectorPort(port: InspectorPort, element: HTMLElement | null = port.element ?? null): InspectorPort {
  return {
    id: port.id,
    name: port.name,
    ...(port.slot !== undefined && { slot: port.slot }),
    ...(port.status !== undefined && { status: port.status }),
    ...(port.summary !== undefined && { summary: port.summary }),
    ...(port.facts !== undefined && { facts: port.facts }),
    ...(port.handles !== undefined && { handles: port.handles }),
    ...(port.controls !== undefined && { controls: port.controls }),
    element,
  }
}

/**
 * Declares an inspector port for a custom component while it is mounted. Updates automatically when its summary,
 * facts, handles, or controls change, and cleans up on unmount so Edit Mode always reflects what is shown now.
 */
export function useInspector(port: InspectorPort | undefined, onControl?: InspectorControlHandler): void {
  const handlerRef = useRef(onControl)

  handlerRef.current = onControl

  const id = port?.id
  const signature = inspectorSignature(port)
  const element = port?.element ?? null

  useEffect(() => {
    if (!port || !id) return

    const next = normalizeInspectorPort(port, element)

    registerInspector(next, (controlId, value) => handlerRef.current?.(controlId, value))
  }, [id, signature, element])

  useEffect(() => {
    if (!id) return

    return () => unregisterInspector(id)
  }, [id])
}
