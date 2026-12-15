// Tests for Content.Markdown (`framework/kit/layouts/markdown.tsx` and its renderer `markdown-render.tsx`): the text shows
// as written until the renderer is in, then GitHub Flavored Markdown in the one prose style, a note's density, and a
// title's inline run with no blocks.
import { describe, expect, it } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { Content } from "../../framework/kit/index.ts"
import { MarkdownBody } from "../../framework/kit/layouts/markdown-render.tsx"

describe("Content.Markdown", () => {
  it("shows a block as written, muted, and a title as its words in its own colour, until its renderer is in", () => {
    const html = renderToStaticMarkup(<Content.Markdown text={"# Plan\n\n**bold**"} />)
    const title = renderToStaticMarkup(<Content.Markdown inline text={"Ship `baba open` **now**, see [docs](https://example.com)"} />)

    expect(html).toContain("# Plan")
    expect(html).toContain("**bold**")
    expect(html).toContain("text-muted-foreground")
    expect(title).toContain("Ship baba open now, see docs")
    expect(title).not.toContain("text-muted-foreground")
  })

  it("draws a title with no Markdown in it at once, with no renderer to wait for", () => {
    expect(renderToStaticMarkup(<Content.Markdown inline text="Ship it now" />)).toBe('<span data-slot="markdown" class="baba-markdown-inline">Ship it now</span>')
  })

  it("draws GitHub Flavored Markdown in the one prose style", () => {
    const html = renderToStaticMarkup(
      <MarkdownBody text={"- Keep **one level** with *italic* and ~~old~~ and `code`.\n- [x] done\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n[docs](https://example.com) [here](./x.md)"} />
    )

    expect(html).toContain('class="baba-markdown"')
    expect(html).toContain('data-density="prose"')
    for (const tag of ["<strong", "<em", "<del", "<code", 'type="checkbox"', 'class="baba-markdown-table"']) expect(html).toContain(tag)
    expect(html).toContain('href="https://example.com" target="_blank" rel="noreferrer noopener"')
    expect(html).not.toContain('href="./x.md" target')
  })

  it("sets a note small and tight, and colours fenced code where it is given a highlighter", () => {
    const html = renderToStaticMarkup(<MarkdownBody text={"```ts\nconst a = 1\n```"} density="note" highlight={(code) => `<b>${code}</b>`} />)

    expect(html).toContain('data-density="note"')
    expect(html).toContain('class="hljs language-ts"')
    expect(html).toContain("<b>const a = 1</b>")
  })

  it("draws a title as one inline run: its code and emphasis, no blocks", () => {
    const html = renderToStaticMarkup(<MarkdownBody inline text={"1. Ship `baba open` **now**"} />)

    expect(html).toStartWith('<span data-slot="markdown" class="baba-markdown-inline">')
    expect(html).toContain("1. Ship <code>baba open</code> <strong>now</strong>")
    expect(html).not.toMatch(/<(p|ol|li|h1)\b/)
  })

  it("keeps a note's link to the page as text, and one with its own address a link", () => {
    const html = renderToStaticMarkup(<MarkdownBody density="note" text={"[here](./x.md) and [docs](https://example.com)"} />)

    expect(html).toContain("<span>here</span>")
    expect(html).toContain('href="https://example.com"')
  })
})
