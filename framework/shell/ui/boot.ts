// What the page was served with, read once before it first draws: the door's boot island (core/runtime/door.ts), the
// change the stream counts from, the per-tab ownership snapshot, and the views the shell named for the page's path.
import type { OwnerSnapshot } from "../../core/index.ts"
import { BOOT_ID } from "../../core/runtime/boot.ts"

export type Boot = { version?: number; owners: OwnerSnapshot; views: Record<string, unknown> }

/** The island's text as the page's state: nothing where there is none or it does not read. */
export function parseBoot(text: string | null | undefined): Boot {
  try {
    const value = JSON.parse(text ?? "") as Partial<Boot> | null

    if (!value || typeof value !== "object") return { owners: {}, views: {} }

    return {
      ...(typeof value.version === "number" && { version: value.version }),
      owners: value.owners && typeof value.owners === "object" ? value.owners : {},
      views: value.views && typeof value.views === "object" ? value.views : {},
    }
  } catch {
    return { owners: {}, views: {} }
  }
}

let read: Boot | undefined

/** The page's boot, read from the document once. */
export const boot = (): Boot => (read ??= parseBoot(typeof document === "undefined" ? undefined : document.getElementById(BOOT_ID)?.textContent))

/** The view the page was served with at `path`, taken once: a later look reads the door. */
export function booted<V>(path: string): V | undefined {
  const views = boot().views
  const view = views[path] as V | undefined

  delete views[path]

  return view
}

/** Whether the stream's change still says what the page was served: only its first, of the version the island gave. */
export function servedAs(first: boolean, version: number): boolean {
  return first && boot().version === version
}
