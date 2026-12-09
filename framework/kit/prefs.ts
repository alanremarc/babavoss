// Client-side bridge to the project's canonical UI preferences cache (<main-worktree>/.baba/.state/prefs.json),
// seeded in #babavoss-settings on initial HTML load and synced back via PATCH /_/prefs.json so sidebar widths, collapse
// states, and tree folds carry across sessions, ports, and git worktrees. Falls back to sessionStorage when unhosted.
const cache = new Map<string, string>()
const pending: Record<string, string | null> = {}
let loaded = false
let hosted = false
let timer: ReturnType<typeof setTimeout> | undefined

function ensureLoaded() {
  if (loaded) return
  loaded = true
  if (typeof document === "undefined") return

  const node = document.getElementById("babavoss-settings")

  if (!node?.textContent) return
  try {
    const parsed = JSON.parse(node.textContent) as { prefs?: Record<string, unknown> }

    if (parsed && typeof parsed === "object" && parsed.prefs && typeof parsed.prefs === "object") {
      hosted = true
      for (const [k, v] of Object.entries(parsed.prefs)) {
        if (typeof v === "string") cache.set(k, v)
      }
    }
  } catch {}
  if (hosted && typeof window !== "undefined") {
    window.addEventListener("pagehide", flushPrefs)
  }
}

function flushPrefs() {
  clearTimeout(timer)
  timer = undefined

  const keys = Object.keys(pending)

  if (!keys.length || !hosted || typeof fetch === "undefined") return

  const body = JSON.stringify(pending)

  for (const k of keys) delete pending[k]
  void fetch("/_/prefs.json", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {})
}

/** Reads a project UI preference from the canonical worktree cache, falling back to sessionStorage. */
export function readPref(key: string): string | null {
  ensureLoaded()
  if (cache.has(key)) return cache.get(key)!
  try {
    return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null
  } catch {
    return null
  }
}

/** Writes a project UI preference to memory, sessionStorage, and (debounced) the canonical main-worktree prefs file. */
export function writePref(key: string, value: string): void {
  ensureLoaded()
  cache.set(key, value)
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, value)
  } catch {}
  if (!hosted) return
  pending[key] = value
  clearTimeout(timer)
  timer = setTimeout(flushPrefs, 150)
}
