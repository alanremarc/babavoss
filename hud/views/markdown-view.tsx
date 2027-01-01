// The drawing of Markdown: GitHub's dialect with its callouts, links that lead out, and tables that scroll by themselves.
import { Children, cloneElement, createContext, isValidElement, useContext } from "react"
import type { ReactElement, ReactNode } from "react"
import ReactMarkdown from "react-markdown"
import type { Components } from "react-markdown"
import gfm from "remark-gfm"
import { Text } from "../ui/layout.tsx"
import type { Tone } from "../ui/layout.tsx"
import { Link } from "./link.tsx"
import type { MarkdownProps } from "./markdown.tsx"

const callouts: Record<string, Tone> = {
  NOTE: "muted",
  TIP: "success",
  IMPORTANT: "default",
  WARNING: "warning",
  CAUTION: "danger",
}
const callout = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i

function Quote({ children }: { children?: ReactNode }) {
  const parts = Children.toArray(children)
  const first = parts.find((c): c is ReactElement<{ children?: ReactNode }> => isValidElement(c))
  const [lead, ...rest] = Children.toArray(first?.props.children)
  const kind = typeof lead === "string" ? callout.exec(lead)?.[1]?.toUpperCase() : undefined
  if (!first || !kind) return <blockquote>{children}</blockquote>
  const said = [(lead as string).replace(callout, ""), ...rest]
  return (
    <blockquote>
      <Text strong tone={callouts[kind]}>
        {kind[0] + kind.slice(1).toLowerCase()}
      </Text>
      {said.some((s) => s !== "") && cloneElement(first, {}, ...said)}
      {parts.slice(parts.indexOf(first) + 1)}
    </blockquote>
  )
}

/** The renderers read these from here, so what they draw keeps its state while the text around it changes. */
const Own = createContext<Pick<MarkdownProps, "picture" | "link" | "block">>({})
function Anchor({ href, children }: { href: string; children?: ReactNode }) {
  const open = useContext(Own).link?.(href)
  return open ? (
    <button
      type="button"
      title={href}
      onClick={open}
      className="inline text-left underline underline-offset-2 select-text"
    >
      {children}
    </button>
  ) : (
    <span title={href}>{children}</span>
  )
}
function Picture({ src, alt = "" }: { src: string; alt?: string }) {
  return (
    useContext(Own).picture?.(src, alt) ?? (
      <Text as="span" tone="muted">
        {alt || src}
      </Text>
    )
  )
}
type Node = {
  value?: string
  tagName?: string
  properties?: { className?: unknown }
  data?: { meta?: unknown }
  children?: Node[]
}
const words = (n: Node): string => n.value ?? (n.children ?? []).map(words).join("")
function Block({ node, children }: { node?: Node; children?: ReactNode }) {
  const code = node?.children?.find((c) => c.tagName === "code")
  const language = /language-(\S+)/.exec([code?.properties?.className].flat().join(" "))?.[1] ?? ""
  const info = [language, code?.data?.meta].filter(Boolean).join(" ")
  return useContext(Own).block?.(code ? words(code) : "", info) ?? <pre>{children}</pre>
}

const components: Components = {
  a: ({ href = "", children }) =>
    /^https?:/.test(href) ? <Link href={href}>{children}</Link> : <Anchor href={href}>{children}</Anchor>,
  img: ({ src, alt }) => <Picture src={String(src)} alt={alt} />,
  // A drawn picture is a block, which a paragraph cannot hold.
  p: ({ node, children }) =>
    node?.children.some((c) => "tagName" in c && c.tagName === "img") ? <div>{children}</div> : <p>{children}</p>,
  pre: ({ node, children }) => <Block node={node as Node | undefined}>{children}</Block>,
  blockquote: ({ children }) => <Quote>{children}</Quote>,
  table: ({ children }) => (
    <div className="scroll-fade my-3 overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
}
const plugins = [gfm]

export default function MarkdownView({ children, picture, link, block }: MarkdownProps) {
  return (
    <article
      className={`text-[0.875rem]/[1.65] select-text [overflow-wrap:anywhere]
        [&_:is(h1,h2,h3,h4)]:scroll-mt-13 [&_:is(h1,h2,h3,h4)]:font-semibold [&>:first-child]:mt-0 [&>:last-child]:mb-0
        [&_:is(h1,h2)]:mt-6 [&_:is(h1,h2)]:mb-1.5 [&_:is(h1,h2)]:text-[0.9375rem]/normal
        [&_:is(h3,h4)]:mt-4 [&_:is(h3,h4)]:mb-1 [&_:is(h3,h4)]:text-base/normal
        [&_p]:my-2 [&_strong]:font-semibold [&_hr]:my-5 [&_hr]:border-border-subtle
        [&_blockquote]:my-3 [&_blockquote]:rounded-2xl [&_blockquote]:bg-muted [&_blockquote]:px-3.5 [&_blockquote]:py-2.5 [&_blockquote>:first-child]:mt-0 [&_blockquote>:last-child]:mb-0 [&_blockquote>p]:my-1
        [&_ul]:list-disc [&_ol]:list-decimal [&_:is(ol,ul)]:my-2 [&_:is(ol,ul)]:pl-5 [&_li]:my-1 [&_li]:pl-0.5 [&_li::marker]:text-subtle-foreground
        [&_.task-list-item]:list-none [&_.task-list-item]:-ml-5 [&_input]:mr-1.5 [&_input]:align-[-2px]
        [&_pre]:my-3 [&_pre]:rounded-2xl [&_pre]:bg-muted [&_pre]:px-3.5 [&_pre]:py-2.5 [&_pre]:text-sm/relaxed
        [&_pre>code]:scroll-fade [&_pre>code]:block [&_pre>code]:overflow-x-auto
        [&_code]:font-mono [&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:bg-accent [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:text-[0.9em]
        [&_table]:w-full [&_table]:text-base [&_:is(td,th)]:min-w-24 [&_:is(td,th)]:border-b [&_:is(td,th)]:border-border-subtle [&_:is(td,th)]:py-1.5 [&_:is(td,th)]:pr-4 [&_:is(td,th)]:text-left [&_:is(td,th)]:align-top [&_:is(td,th)]:[overflow-wrap:break-word]`}
    >
      <Own value={{ picture, link, block }}>
        <ReactMarkdown skipHtml remarkPlugins={plugins} components={components}>
          {children}
        </ReactMarkdown>
      </Own>
    </article>
  )
}
