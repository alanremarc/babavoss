// Unit tests for the reader's syntax highlighter, balanced multi-line span splitter, inline find decorator, and YAML
// frontmatter parser.
import { describe, expect, test } from "bun:test"
import { decorateLineMatches, findMatches, highlightLines, splitBalancedLines } from "../ui/highlight.ts"
import { splitFrontmatter } from "../ui/markdown-preview.tsx"

describe("files syntax and markdown helpers", () => {
  test("balances multi-line syntax spans across every line break", () => {
    const lines = splitBalancedLines('<span class="hljs-comment">/* line 1\nline 2 */</span>')

    expect(lines).toEqual([
      '<span class="hljs-comment">/* line 1</span>',
      '<span class="hljs-comment">line 2 */</span>',
    ])
  })

  test("highlights TypeScript and injects find-in-file marks without corrupting entities or spans", () => {
    const source = "const ok = a < b && a > 0\nconst next = ok"
    const lines = highlightLines(source, "typescript")

    expect(lines.length).toBe(2)

    const plain = source.split("\n")
    const matches = findMatches(plain, "ok", false)

    expect(matches.map((m) => [m.line, m.start, m.end])).toEqual([
      [1, 6, 8],
      [2, 13, 15],
    ])

    const decorated = decorateLineMatches(lines[0]!, [matches[0]!], 0)

    expect(decorated).toContain('<mark class="files-match files-match-active" data-match="0">ok</mark>')
    expect(decorated).toContain("&lt;")
  })

  test("splits optional YAML frontmatter cleanly from Markdown body", () => {
    const parsed = splitFrontmatter('---\ntitle: "Files"\ndescription: Read-only explorer\n---\n\n# Heading\n')

    expect(parsed.entries).toEqual([
      { key: "title", value: "Files" },
      { key: "description", value: "Read-only explorer" },
    ])
    expect(parsed.body).toBe("\n# Heading\n")
  })
})
