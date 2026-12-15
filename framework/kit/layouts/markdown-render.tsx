// The kit's one Markdown renderer, loaded apart by Content.Markdown (markdown.tsx): GitHub Flavored Markdown over
// react-markdown, drawn in the kit's one prose style (markdown.css), as a block or as one inline run of a title.
import type { ReactNode } from "react"
import Markdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { cn } from "../cn.ts"

export type MarkdownDensity = "prose" | "note"

export type MarkdownProps = {
  text: string
  /** One run of a title or a line: its code, emphasis and links, no blocks. */
  inline?: boolean
  /** `note` sets the text small and tight, for a sticky note or a card. */
  density?: MarkdownDensity
  /** Highlights a fenced block's code as HTML, or says null to leave it plain. */
  highlight?: (code: string, language: string) => string | null
  className?: string
}

const external = /^[a-z][a-z0-9+.-]*:/i
const INLINE = ["p", "a", "code", "strong", "em", "del", "br"]

const link: Components["a"] = ({ node: _node, href, ...props }) =>
  href && external.test(href) ? <a {...props} href={href} target="_blank" rel="noreferrer noopener" /> : <a {...props} href={href} />

/** In a note, only a link with its own address is a link: one relative to the page would take the surface's page elsewhere. */
const noteLink: Components["a"] = (props) => (props.href && external.test(props.href) ? link(props) : <span>{props.children}</span>)

const blocks = (highlight: MarkdownProps["highlight"], density: MarkdownDensity): Components => ({
  a: density === "note" ? noteLink : link,
  table: ({ node: _node, ...props }) => (
    <div className="baba-markdown-table" role="region" aria-label="Table" tabIndex={0}>
      <table {...props} />
    </div>
  ),
  pre: ({ node: _node, ...props }) => <pre {...props} tabIndex={0} aria-label="Code block" />,
  code: ({ node: _node, className, children, ...props }) => {
    const language = /language-([\w+-]+)/.exec(className ?? "")?.[1]
    const html = language && highlight ? highlight(String(children).replace(/\n$/, ""), language) : null

    return html === null ? (
      <code {...props} className={className}>
        {children}
      </code>
    ) : (
      <code {...props} className={cn("hljs", className)} dangerouslySetInnerHTML={{ __html: html }} />
    )
  },
})

const inline: Components = { a: link, p: ({ children }) => <>{children}</> }

/** A run that opens like a block (a heading, a quote, a list item) is read as its text: a title is one line. */
const asRun = (text: string) => text.replace(/^(\s*)([#>*+-]|\d+[.)])/, "$1\\$2")

export function MarkdownBody({ text, inline: run, density = "prose", highlight, className }: MarkdownProps): ReactNode {
  if (run) {
    return (
      <span data-slot="markdown" className={cn("baba-markdown-inline", className)}>
        <Markdown remarkPlugins={[remarkGfm]} allowedElements={INLINE} unwrapDisallowed components={inline}>
          {asRun(text)}
        </Markdown>
      </span>
    )
  }

  return (
    <div data-slot="markdown" data-density={density} className={cn("baba-markdown", className)}>
      <Markdown remarkPlugins={[remarkGfm]} components={blocks(highlight, density)}>
        {text}
      </Markdown>
    </div>
  )
}
