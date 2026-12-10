// Browser runtime bridge & dynamic Blob ESM loader for project custom React views (`canvases/views/*.tsx` & `.local/canvases/views/*.tsx`).
// Exposes Canvas's single React + babavoss/kit instances to compiled custom modules and hot-reloads whenever mtime changes.
import * as React from "react"
import * as jsxRuntime from "react/jsx-runtime"
import { useEffect, useState, type ComponentType } from "react"
import * as kit from "babavoss/kit/index.ts"

declare global {
  var __BABA_CANVAS_DEPS__:
    | {
        react: typeof React
        jsxRuntime: typeof jsxRuntime
        kit: typeof kit
      }
    | undefined
}

/** Installs the shared React + Kit module bridge on globalThis once so custom `.tsx` views share one React instance. */
export function installCanvasDepsBridge(): void {
  if (!globalThis.__BABA_CANVAS_DEPS__) {
    globalThis.__BABA_CANVAS_DEPS__ = { react: React, jsxRuntime, kit }
  }
}

export type CustomViewProps = Record<string, unknown> & {
  children?: React.ReactNode
}

type LoadEntry =
  | { status: "ready"; Component: ComponentType<CustomViewProps> }
  | { status: "error"; error: string }

const moduleCache = new Map<string, LoadEntry>()
const inflight = new Map<string, Promise<LoadEntry>>()

const basePrefix = (): string => {
  if (typeof document === "undefined") return ""
  const meta = document.querySelector<HTMLMetaElement>('meta[name="babavoss:base"]')?.content ?? ""

  return meta.replace(/\/$/, "")
}

async function fetchAndLoadCustomView(name: string, version: number): Promise<LoadEntry> {
  installCanvasDepsBridge()
  const key = `${name}@${version}`
  const hit = moduleCache.get(key)

  if (hit) return hit

  const pending = inflight.get(key)

  if (pending) return pending

  const run = (async (): Promise<LoadEntry> => {
    try {
      const url = `${basePrefix()}/views/code/${encodeURIComponent(name)}?v=${version}`
      const res = await fetch(url, { headers: { accept: "application/json" } })

      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText)

        return { status: "error", error: `Custom view "${name}" failed to load (${res.status}): ${text}` }
      }

      const payload = (await res.json()) as { code?: string; error?: string }

      if (payload.error || !payload.code) {
        return { status: "error", error: payload.error ?? `Custom view "${name}" produced no code` }
      }

      const blob = new Blob([payload.code], { type: "text/javascript" })
      const blobUrl = URL.createObjectURL(blob)

      try {
        const mod = (await import(/* @vite-ignore */ blobUrl)) as { default?: ComponentType<CustomViewProps>; [key: string]: unknown }
        const Component =
          typeof mod.default === "function"
            ? mod.default
            : (Object.values(mod).find((v) => typeof v === "function") as ComponentType<CustomViewProps> | undefined)

        if (!Component) {
          return { status: "error", error: `Custom view "${name}" has no default React component export` }
        }

        // Drop stale cached versions of this custom view.
        for (const existing of moduleCache.keys()) {
          if (existing.startsWith(`${name}@`) && existing !== key) moduleCache.delete(existing)
        }

        const entry: LoadEntry = { status: "ready", Component }

        moduleCache.set(key, entry)

        return entry
      } finally {
        URL.revokeObjectURL(blobUrl)
      }
    } catch (error) {
      return { status: "error", error: error instanceof Error ? error.message : String(error) }
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, run)

  return run
}

/** React hook that loads and caches a compiled project `.tsx` view, hot-reloading whenever `version` (mtime) bumps. */
export function useCustomViewComponent(
  name: string,
  version: number,
): { Component?: ComponentType<CustomViewProps>; loading: boolean; error?: string } {
  const key = `${name}@${version}`
  const cached = moduleCache.get(key)
  const [result, setResult] = useState<LoadEntry | undefined>(cached)

  useEffect(() => {
    const hit = moduleCache.get(key)

    if (hit) {
      setResult(hit)

      return
    }
    let alive = true

    void fetchAndLoadCustomView(name, version).then((entry) => {
      if (alive) setResult(entry)
    })

    return () => {
      alive = false
    }
  }, [key, name, version])

  if (!result) return { loading: true }
  if (result.status === "error") return { loading: false, error: result.error }

  return { Component: result.Component, loading: false }
}
