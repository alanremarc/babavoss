// Syntax highlighting for the lines around a finding: a file's text coloured by highlight.js, split into lines
// that each stand alone, and the grammar a path is read in; the palette is styles.css.
import hljs from "highlight.js/lib/common"

/** Past this many characters a text is drawn plain: colour is not worth a frozen page. */
const MOST = 250_000
const LANGUAGES: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  json: "json",
  md: "markdown",
  css: "css",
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
}

export const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
/** The grammar a path is read in, by its extension; plain text where none is known. */
export const languageOf = (path: string) => LANGUAGES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "plaintext"

/** Highlighted HTML split into its lines, each closing the spans it opened and reopening those it carries over. */
const balanced = (html: string) => {
  const open: string[] = []

  return html.split("\n").map((line) => {
    const before = open.join("")

    for (const [tag] of line.matchAll(/<\/?span\b[^>]*>/g)) {
      if (tag.startsWith("</")) open.pop()
      else open.push(tag)
    }

    return before + line + "</span>".repeat(open.length)
  })
}

/** A text as highlighted HTML, one string a line. */
export function highlightLines(source: string, language: string): string[] {
  const text = source.replace(/\r\n/g, "\n")

  if (!text) return [""]
  if (language === "plaintext" || text.length > MOST || !hljs.getLanguage(language)) return text.split("\n").map(escaped)

  try {
    return balanced(hljs.highlight(text, { language, ignoreIllegals: true }).value)
  } catch {
    return text.split("\n").map(escaped)
  }
}
