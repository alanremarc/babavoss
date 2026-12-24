// What Studio needs for the settings of one tool: the address of its own page, and the file access it declares

import type { ApiToolSummary } from "../../sdk/contracts/index.ts"

/** A short word that follows from a text alone, and can stand in the name of a host. */
function hashOf(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  }

  return (hash >>> 0).toString(36)
}

/** The settings page of a tool has an origin of its own, one per folder. */
export function settingsPageUrl(tool: string, folder: string, port: number): string {
  return `http://${encodeURIComponent(tool)}.baba-settings-${hashOf(folder)}.localhost:${port}/?__page=settings&__folder=${encodeURIComponent(folder)}`
}

/** The host calls that reach the file paths a tool declares. */
export function fileAccessOf(apiTool?: ApiToolSummary): readonly string[] {
  const { read, write, watch } = apiTool?.paths ?? {}

  return [read && "host.fs.read", write && "host.fs.write", watch && "host.fs.watch"].filter((call) => call !== undefined)
}
