// Strictly read-only filesystem helpers for the Files explorer: lazy single-directory reads, bounded file inspection
// (UTF-8 text up to 512 KB, inline image preview up to 5 MB, binary hex dump), and fast BFS filename search.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from "node:path"
import { detectLanguage } from "./languages.ts"

export const MAX_TEXT_BYTES = 512 * 1024
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const HEX_PREVIEW_BYTES = 256
export const SEARCH_MAX_RESULTS = 60
export const SEARCH_MAX_VISITS = 5000

const IMAGE_MIMES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
}

const SKIP_SEARCH_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".cache",
  "target",
  ".turbo",
  ".parcel-cache",
  ".venv",
  "__pycache__",
  "coverage",
  ".out",
  ".svelte-kit",
  ".astro",
])

export type EntryKind = "dir" | "file" | "symlink" | "other"

export type DirEntry = {
  name: string
  path: string
  kind: EntryKind
  size: number
  mtimeMs: number
  hidden: boolean
  isSymlink: boolean
}

export type DirListing = {
  path: string
  entries: DirEntry[]
  error?: string
}

export type FileView =
  | {
      kind: "text"
      path: string
      name: string
      size: number
      mtimeMs: number
      language: string
      languageLabel: string
      tabSize: number
      previewable?: "markdown" | "svg"
      content: string
      lines: number
      truncated: boolean
    }
  | {
      kind: "image"
      path: string
      name: string
      size: number
      mtimeMs: number
      mime: string
      dataUrl: string
    }
  | {
      kind: "binary"
      path: string
      name: string
      size: number
      mtimeMs: number
      hexPreview: string
    }
  | {
      kind: "too-large"
      path: string
      name: string
      size: number
      mtimeMs: number
      limitBytes: number
    }
  | {
      kind: "error"
      path: string
      name: string
      message: string
    }

export type SearchHit = {
  name: string
  path: string
  relPath: string
  kind: "dir" | "file"
}

export type SearchResult = {
  query: string
  hits: SearchHit[]
  capped: boolean
}

export type DiskIO = {
  listDir: (dir: string, includeHidden: boolean) => DirListing
  readFile: (filePath: string) => FileView
  statKind: (target: string) => EntryKind | null
  searchFiles: (root: string, query: string, includeHidden: boolean, limit?: number) => SearchResult
}

/** Resolves `~`, relative paths (against `base`), and redundant separators into a clean absolute path. */
export function normalizePath(input: string, base: string): string {
  const trimmed = input.trim()

  if (!trimmed) return resolve(base)
  if (trimmed === "~") return resolve(homedir())
  if (trimmed.startsWith("~/")) return resolve(homedir(), trimmed.slice(2))

  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(base, trimmed)
}

/** True when `target` equals `root` or sits inside `root`. */
export function isInsideRoot(target: string, root: string): boolean {
  const rel = relative(root, target)

  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))
}

/** Short display path relative to `root` when inside it, else the absolute path. */
export function displayRelative(target: string, root: string): string {
  if (target === root) return basename(root) || root
  if (!isInsideRoot(target, root)) return target

  return relative(root, target)
}

/** Returns every ancestor directory from `root` down to `target`'s parent (inclusive) when inside `root`. */
export function ancestorsBetween(root: string, target: string): string[] {
  const normRoot = resolve(root)
  const normTarget = resolve(target)

  if (!isInsideRoot(normTarget, normRoot)) return []

  const chain: string[] = []
  let cur = dirname(normTarget)

  while (true) {
    chain.push(cur)
    if (cur === normRoot) break
    const parent = dirname(cur)

    if (parent === cur) break
    cur = parent
  }

  return chain.reverse()
}

/** Encodes a file path cleanly into a single URL-safe route segment. */
export function encodeRoutePath(filePath: string): string {
  return Buffer.from(filePath, "utf8").toString("base64url")
}

/** Decodes a base64url route segment (or falls back to raw relative path) into a normalized absolute path. */
export function decodeRoutePath(param: string, project: string): string {
  if (!param) return project

  try {
    const decoded = Buffer.from(param, "base64url").toString("utf8")

    if (decoded && encodeRoutePath(decoded) === param && !decoded.includes("\0")) {
      return normalizePath(decoded, project)
    }
  } catch {
    // Fall through to treating the param as a plain project-relative filename.
  }

  return normalizePath(decodeURIComponent(param), project)
}

/** Formats byte counts compactly for metadata badges and status footers. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

const isBinaryBuffer = (buf: Buffer): boolean => {
  const sample = Math.min(buf.length, 8192)
  let suspicious = 0

  for (let i = 0; i < sample; i++) {
    const b = buf[i]!

    if (b === 0) return true
    if (b < 7 || (b > 14 && b < 32 && b !== 27)) suspicious++
  }

  return sample > 0 && suspicious / sample > 0.15
}

const formatHexDump = (buf: Buffer): string => {
  const slice = buf.subarray(0, HEX_PREVIEW_BYTES)
  const rows: string[] = []

  for (let offset = 0; offset < slice.length; offset += 16) {
    const chunk = slice.subarray(offset, offset + 16)
    const addr = offset.toString(16).padStart(4, "0")
    const hexLeft: string[] = []
    const hexRight: string[] = []
    let ascii = ""

    for (let i = 0; i < 16; i++) {
      if (i < chunk.length) {
        const b = chunk[i]!
        const h = b.toString(16).padStart(2, "0")

        if (i < 8) hexLeft.push(h)
        else hexRight.push(h)
        ascii += b >= 32 && b <= 126 ? String.fromCharCode(b) : "."
      } else {
        if (i < 8) hexLeft.push("  ")
        else hexRight.push("  ")
        ascii += " "
      }
    }

    rows.push(`${addr}  ${hexLeft.join(" ")}  ${hexRight.join(" ")}  |${ascii}|`)
  }

  return rows.join("\n")
}

const countLines = (text: string): number => {
  if (!text) return 0

  let lines = 1

  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) lines++
  }

  return lines
}

const readBounded = (filePath: string, limit: number): Buffer => {
  const fd = openSync(filePath, "r")

  try {
    const buf = Buffer.allocUnsafe(limit)
    const bytesRead = readSync(fd, buf, 0, limit, 0)

    return buf.subarray(0, bytesRead)
  } finally {
    closeSync(fd)
  }
}

const errorMessage = (err: unknown): string => {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code)

    if (code === "ENOENT") return "Path no longer exists"
    if (code === "EACCES" || code === "EPERM") return "Permission denied"
    if (code === "EISDIR") return "Path is a directory"
    if (code === "ENOTDIR") return "Path is not a directory"
  }

  return err instanceof Error ? err.message : String(err)
}

/** Lists one directory's immediate entries, folders first, sorted case-insensitively. */
export function listDir(dir: string, includeHidden: boolean): DirListing {
  try {
    const names = readdirSync(dir)
    const entries: DirEntry[] = []

    for (const name of names) {
      const hidden = name.startsWith(".")

      if (!includeHidden && hidden) continue
      const full = join(dir, name)

      try {
        const lstat = lstatSync(full)
        const isSymlink = lstat.isSymbolicLink()
        let kind: EntryKind = "other"
        let size = lstat.size
        let mtimeMs = lstat.mtimeMs

        if (isSymlink) {
          try {
            const target = statSync(full)

            kind = target.isDirectory() ? "dir" : target.isFile() ? "file" : "symlink"
            size = target.size
            mtimeMs = target.mtimeMs
          } catch {
            kind = "symlink"
          }
        } else if (lstat.isDirectory()) {
          kind = "dir"
        } else if (lstat.isFile()) {
          kind = "file"
        }

        entries.push({ name, path: full, kind, size, mtimeMs, hidden, isSymlink })
      } catch {
        entries.push({ name, path: full, kind: "other", size: 0, mtimeMs: 0, hidden, isSymlink: false })
      }
    }

    entries.sort((a, b) => {
      const aDir = a.kind === "dir" ? 0 : 1
      const bDir = b.kind === "dir" ? 0 : 1

      if (aDir !== bDir) return aDir - bDir

      return a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true })
    })

    return { path: dir, entries }
  } catch (err) {
    return { path: dir, entries: [], error: errorMessage(err) }
  }
}

/** Reads a file safely in read-only mode with size caps, image preview, and binary hex fallback. */
export function readFileEntry(filePath: string): FileView {
  const name = basename(filePath) || filePath

  try {
    const st = statSync(filePath)

    if (st.isDirectory()) {
      return { kind: "error", path: filePath, name, message: "Cannot open a directory as a file" }
    }

    const ext = extname(name).toLowerCase()
    const mime = IMAGE_MIMES[ext]

    if (mime) {
      if (st.size > MAX_IMAGE_BYTES) {
        return { kind: "too-large", path: filePath, name, size: st.size, mtimeMs: st.mtimeMs, limitBytes: MAX_IMAGE_BYTES }
      }

      const raw = readFileSync(filePath)

      return {
        kind: "image",
        path: filePath,
        name,
        size: st.size,
        mtimeMs: st.mtimeMs,
        mime,
        dataUrl: `data:${mime};base64,${raw.toString("base64")}`,
      }
    }

    const sampleLen = Math.min(st.size, MAX_TEXT_BYTES)
    const buf = sampleLen > 0 ? readBounded(filePath, sampleLen) : Buffer.alloc(0)

    if (isBinaryBuffer(buf)) {
      return {
        kind: "binary",
        path: filePath,
        name,
        size: st.size,
        mtimeMs: st.mtimeMs,
        hexPreview: formatHexDump(buf),
      }
    }

    const content = buf.toString("utf8")
    const truncated = st.size > MAX_TEXT_BYTES
    const lang = detectLanguage(filePath)

    return {
      kind: "text",
      path: filePath,
      name,
      size: st.size,
      mtimeMs: st.mtimeMs,
      language: lang.id,
      languageLabel: lang.label,
      tabSize: lang.tabSize,
      ...(lang.previewable ? { previewable: lang.previewable } : {}),
      content,
      lines: countLines(content),
      truncated,
    }
  } catch (err) {
    return { kind: "error", path: filePath, name, message: errorMessage(err) }
  }
}

/** Returns the entry kind of an existing path, or null when missing/unreadable. */
export function statKind(target: string): EntryKind | null {
  try {
    const st = statSync(target)

    if (st.isDirectory()) return "dir"
    if (st.isFile()) return "file"

    return "other"
  } catch {
    return null
  }
}

/** Fast breadth-first filename search inside `root`, skipping heavy build/vendor folders unless explicitly named. */
export function searchFiles(root: string, rawQuery: string, includeHidden: boolean, limit = SEARCH_MAX_RESULTS): SearchResult {
  const query = rawQuery.trim()

  if (!query) return { query: "", hits: [], capped: false }

  const needle = query.toLowerCase()
  const tokens = needle.split(/\s+/).filter(Boolean)
  const scored: { hit: SearchHit; score: number }[] = []
  const queue: string[] = [root]
  let visited = 0
  let capped = false

  while (queue.length > 0 && visited < SEARCH_MAX_VISITS) {
    const dir = queue.shift()!
    let names: string[]

    try {
      names = readdirSync(dir)
    } catch {
      continue
    }

    for (const name of names) {
      if (visited >= SEARCH_MAX_VISITS) {
        capped = true
        break
      }
      const hidden = name.startsWith(".")

      if (!includeHidden && hidden && !needle.startsWith(".")) continue
      if (SKIP_SEARCH_DIRS.has(name) && !needle.includes(name.toLowerCase())) continue
      visited++

      const full = join(dir, name)
      let kind: "dir" | "file" | null = null

      try {
        const st = lstatSync(full)

        if (st.isDirectory()) kind = "dir"
        else if (st.isFile()) kind = "file"
      } catch {
        continue
      }

      if (!kind) continue
      const relPath = relative(root, full)
      const lowerName = name.toLowerCase()
      const lowerRel = relPath.toLowerCase()

      if (tokens.every((t) => lowerRel.includes(t))) {
        let score = 100

        if (lowerName === needle) score = 0
        else if (lowerName.startsWith(needle)) score = 10
        else if (lowerName.includes(needle)) score = 20
        else score = 40
        if (kind === "dir") score += 5
        score += Math.min(relPath.length, 60) / 100
        scored.push({ hit: { name, path: full, relPath, kind }, score })
      }

      if (kind === "dir") queue.push(full)
    }
  }

  if (queue.length > 0) capped = true

  scored.sort((a, b) => a.score - b.score || a.hit.relPath.localeCompare(b.hit.relPath))

  const hits = scored.slice(0, limit).map((item) => item.hit)

  if (scored.length > limit) capped = true

  return { query, hits, capped }
}

export const nodeDiskIO: DiskIO = {
  listDir,
  readFile: readFileEntry,
  statKind,
  searchFiles,
}
