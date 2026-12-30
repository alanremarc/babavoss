// Read what the highlighter wrote into lines of colored parts, so that a line can be drawn alone.

export type Color = "comment" | "keyword" | "string" | "number" | "name" | "type"
export interface Part {
  text: string
  color?: Color
}

const colors: Record<string, Color> = {
  comment: "comment",
  quote: "comment",
  doctag: "comment",
  keyword: "keyword",
  "selector-tag": "keyword",
  "template-tag": "keyword",
  tag: "keyword",
  name: "keyword",
  bullet: "keyword",
  string: "string",
  regexp: "string",
  char: "string",
  link: "string",
  code: "string",
  number: "number",
  literal: "number",
  symbol: "number",
  variable: "number",
  title: "name",
  section: "name",
  "selector-id": "name",
  "selector-class": "name",
  type: "type",
  built_in: "type",
  attr: "type",
  attribute: "type",
  property: "type",
  meta: "type",
}
const signs: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" }
const pieces = /<span class="hljs-([a-z_-]+)[^"]*">|<span[^>]*>|<\/span>|\n|&(?:amp|lt|gt|quot|#x27);|[^<&\n]+/g

/** A span can go over several lines, so its color is taken along to the next one. */
export function coloredLines(html: string): Part[][] {
  const lines: Part[][] = [[]]
  const around: (Color | undefined)[] = []
  for (const [piece, scope] of html.matchAll(pieces)) {
    if (piece === "</span>") around.pop()
    else if (piece.startsWith("<span")) around.push((scope && colors[scope]) || around.at(-1))
    else if (piece === "\n") lines.push([])
    else {
      const line = lines.at(-1)!
      const color = around.at(-1)
      const text = signs[piece] ?? piece
      const before = line.at(-1)
      if (before && before.color === color) before.text += text
      else line.push(color ? { text, color } : { text })
    }
  }
  return lines
}

const languages: Record<string, string> = {
  tsx: "typescript",
  ts: "typescript",
  mts: "typescript",
  jsx: "javascript",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  css: "css",
  scss: "scss",
  html: "xml",
  xml: "xml",
  svg: "xml",
  vue: "xml",
  md: "markdown",
  mdx: "markdown",
  go: "go",
  rs: "rust",
  py: "python",
  rb: "ruby",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  cs: "csharp",
  c: "c",
  h: "c",
  cpp: "cpp",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  toml: "ini",
  ini: "ini",
  lua: "lua",
  php: "php",
  graphql: "graphql",
  diff: "diff",
  dockerfile: "bash",
}
/** The language of a file by its name, or of a word such as `ts`. */
export const languageOf = (path: string) =>
  languages[
    path
      .slice(path.lastIndexOf("/") + 1)
      .split(".")
      .at(-1)!
      .toLowerCase()
  ]

/** The parts of a line between two of its characters. */
export function cutParts(parts: readonly Part[] = [], from: number, to: number): Part[] {
  let at = 0
  return parts.flatMap((part) => {
    const text = part.text.slice(Math.max(from - at, 0), Math.max(to - at, 0))
    at += part.text.length
    return text ? [{ ...part, text }] : []
  })
}
