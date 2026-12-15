// Syntax highlighting and inline find-in-file decoration: runs highlight.js synchronously, balances multi-line
// <span> tags so every code line renders independently beside its sticky gutter number, and injects <mark> tags
// around search matches without corrupting HTML entities or syntax spans.
import hljs from "highlight.js/lib/common"

const MAX_HIGHLIGHT_CHARS = 250_000
const MAX_FIND_MATCHES = 2000

const LANGUAGES: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  md: "markdown",
  css: "css",
  scss: "scss",
  html: "xml",
  svg: "xml",
  xml: "xml",
  sh: "bash",
  yml: "yaml",
  yaml: "yaml",
  toml: "ini",
  go: "go",
  py: "python",
  cs: "csharp",
  rs: "rust",
  rb: "ruby",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  sql: "sql",
  lua: "lua",
}

/** The grammar a path is read in, by its extension, for a diff the page colours; plain text where none is known. */
export const languageOf = (path: string) => LANGUAGES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext"

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Splits syntax-highlighted HTML into per-line fragments with properly balanced <span> tags across line breaks. */
export function splitBalancedLines(html: string): string[] {
  const rawLines = html.split("\n")
  const openTags: string[] = []
  const result: string[] = []

  for (const line of rawLines) {
    const prefix = openTags.join("")
    const tagRegex = /<\/?span\b[^>]*>/g
    let match: RegExpExecArray | null

    while ((match = tagRegex.exec(line)) !== null) {
      const tag = match[0]

      if (tag.startsWith("</")) openTags.pop()
      else openTags.push(tag)
    }

    const suffix = "</span>".repeat(openTags.length)

    result.push(prefix + line + suffix)
  }

  return result
}

/** Highlights a full source document into balanced per-line HTML strings. */
export function highlightLines(source: string, language: string): string[] {
  const normalized = source.replace(/\r\n/g, "\n")

  if (!normalized) return [""]

  if (language === "plaintext" || normalized.length > MAX_HIGHLIGHT_CHARS || !hljs.getLanguage(language)) {
    return normalized.split("\n").map(escapeHtml)
  }

  try {
    const { value } = hljs.highlight(normalized, { language, ignoreIllegals: true })

    return splitBalancedLines(value)
  } catch {
    return normalized.split("\n").map(escapeHtml)
  }
}

/** Highlights a fenced Markdown code block snippet; returns null when the grammar is unknown or plain text. */
export function highlightSnippet(source: string, language: string): string | null {
  if (!source || source.length > MAX_HIGHLIGHT_CHARS) return null

  const normalized = language.trim().toLowerCase()

  if (!normalized || normalized === "plaintext" || normalized === "text" || normalized === "txt") return null

  const alias = normalized === "tsx" ? "typescript" : normalized === "jsx" ? "javascript" : normalized === "sh" ? "bash" : normalized

  if (!hljs.getLanguage(alias)) return null

  try {
    return hljs.highlight(source, { language: alias, ignoreIllegals: true }).value
  } catch {
    return null
  }
}

export type FindMatch = {
  /** 1-based line number. */
  line: number
  /** 0-based character offset in the line's plain text. */
  start: number
  /** 0-based exclusive end offset in the line's plain text. */
  end: number
  /** 0-based global match index across the document. */
  index: number
}

/** Finds all occurrences of `query` across lines of plain text, capped at MAX_FIND_MATCHES. */
export function findMatches(lines: string[], query: string, caseSensitive: boolean): FindMatch[] {
  if (!query) return []

  const needle = caseSensitive ? query : query.toLowerCase()
  const hits: FindMatch[] = []
  let index = 0

  for (let i = 0; i < lines.length; i++) {
    const hay = caseSensitive ? lines[i]! : lines[i]!.toLowerCase()
    let pos = 0

    while (pos <= hay.length - needle.length) {
      const found = hay.indexOf(needle, pos)

      if (found < 0) break
      hits.push({ line: i + 1, start: found, end: found + needle.length, index: index++ })
      if (hits.length >= MAX_FIND_MATCHES) return hits
      pos = found + Math.max(1, needle.length)
    }
  }

  return hits
}

const decodeEntityLength = (html: string, pos: number): { raw: string; len: number } => {
  const semi = html.indexOf(";", pos)

  if (semi > pos && semi - pos <= 10) {
    return { raw: html.slice(pos, semi + 1), len: semi - pos + 1 }
  }

  return { raw: html[pos]!, len: 1 }
}

/** Wraps plain-text character ranges inside highlighted HTML with <mark> tags without breaking spans or entities. */
export function decorateLineMatches(lineHtml: string, matches: FindMatch[], activeIndex: number): string {
  if (matches.length === 0) return lineHtml

  let out = ""
  let i = 0
  let textPos = 0
  let matchPtr = 0
  const state: { openMark: FindMatch | null } = { openMark: null }

  const closeMark = () => {
    if (!state.openMark) return
    out += "</mark>"
    state.openMark = null
  }

  const openFor = (m: FindMatch) => {
    const cls = m.index === activeIndex ? "files-match files-match-active" : "files-match"

    out += `<mark class="${cls}" data-match="${m.index}">`
    state.openMark = m
  }

  while (i < lineHtml.length) {
    if (lineHtml[i] === "<") {
      const close = lineHtml.indexOf(">", i)

      if (close < 0) {
        out += lineHtml.slice(i)
        break
      }

      const reopen = state.openMark

      if (reopen) closeMark()
      out += lineHtml.slice(i, close + 1)
      if (reopen) openFor(reopen)
      i = close + 1
      continue
    }

    while (matchPtr < matches.length && matches[matchPtr]!.end <= textPos) {
      matchPtr++
    }

    const current = matchPtr < matches.length ? matches[matchPtr]! : null

    if (state.openMark && textPos >= state.openMark.end) {
      closeMark()
    }
    if (!state.openMark && current && textPos >= current.start && textPos < current.end) {
      openFor(current)
    }

    if (lineHtml[i] === "&") {
      const ent = decodeEntityLength(lineHtml, i)

      out += ent.raw
      i += ent.len
    } else {
      out += lineHtml[i]
      i += 1
    }

    textPos += 1

    if (state.openMark && textPos >= state.openMark.end) {
      closeMark()
    }
  }

  if (state.openMark) closeMark()

  return out
}
