// Browser-safe display helpers for Files UI: compact byte formatter, parent path helper, and Lucide file icons.
import type { ReactNode } from "react"
import {
  FileCode2Icon,
  FileIcon,
  FileImageIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTerminalIcon,
  FileTextIcon,
  LockIcon,
} from "lucide-react"

/** Formats byte counts compactly for metadata badges and the read-only status footer. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/** Returns the parent directory portion of a relative path, or empty string for top-level files. */
export function parentDir(relPath: string): string {
  const idx = relPath.lastIndexOf("/")

  return idx > 0 ? relPath.slice(0, idx) : ""
}

/** Picks a crisp Lucide icon for a filename without adding visual noise. */
export function fileIconFor(name: string): ReactNode {
  const lower = name.toLowerCase()
  const cls = "size-glyph shrink-0 text-muted-foreground/75"

  if (lower.endsWith(".lock") || lower.startsWith(".env")) return <LockIcon aria-hidden className={cls} />
  if (/\.(png|jpe?g|gif|webp|avif|ico|bmp|svg)$/.test(lower)) return <FileImageIcon aria-hidden className={cls} />
  if (/\.(json|jsonc|json5|jsonl|yaml|yml|toml)$/.test(lower)) return <FileJsonIcon aria-hidden className={cls} />
  if (/\.(md|markdown|mdx|txt|log)$/.test(lower)) return <FileTextIcon aria-hidden className={cls} />
  if (/\.(csv|tsv)$/.test(lower)) return <FileSpreadsheetIcon aria-hidden className={cls} />
  if (/\.(sh|bash|zsh|fish|ps1|bat|cmd)$/.test(lower) || lower === "makefile" || lower === "dockerfile") {
    return <FileTerminalIcon aria-hidden className={cls} />
  }
  if (/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|css|scss|html|xml|py|rs|go|c|h|cpp|hpp|java|kt|rb|php|lua|sql|nix|swift)$/.test(lower)) {
    return <FileCode2Icon aria-hidden className={cls} />
  }

  return <FileIcon aria-hidden className={cls} />
}
