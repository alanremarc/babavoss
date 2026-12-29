// Display checkout Markdown without fetching media or executing embedded HTML.
import { memo } from "react"
import Markdown from "react-markdown"
import gfm from "remark-gfm"
import type { Nodes } from "hast"
import { destination } from "./document.ts"

function positions() {
  function visit(node: Nodes) {
    if (node.type === "element" && node.position) {
      node.properties.dataLine = node.position.start.line
      node.properties.dataEnd = node.position.end.line
    }
    if ("children" in node) node.children.forEach(visit)
  }
  return visit
}

export const Reading = memo(function Reading({
  files,
  path,
  markdown,
  description,
  follow,
}: {
  files: Record<string, string>
  path: string
  markdown: string
  description?: string
  follow: (file: string) => void
}) {
  return (
    <article
      className="mx-auto max-w-[740px] px-5 pt-8 pb-28 text-[14px] leading-[1.75] [overflow-wrap:anywhere] sm:px-10 sm:pt-10
      [&_h1]:mb-5 [&_h1]:text-[26px] [&_h1]:leading-tight [&_h1]:font-semibold [&_h1]:tracking-tight
      [&_h2]:mt-9 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-tight
      [&_h3]:mt-6 [&_h3]:font-semibold [&_p]:my-3 [&_strong]:font-semibold
      [&_blockquote]:my-5 [&_blockquote]:border-l-2 [&_blockquote]:border-selection/60 [&_blockquote]:pl-4 [&_blockquote]:text-muted-foreground
      [&_ul]:list-disc [&_ol]:list-decimal [&_li]:my-2 [&_li]:pl-1 [&_li::marker]:text-subtle-foreground [&_:is(ol,ul)]:pl-5
      [&_pre]:my-4 [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-muted [&_pre]:p-4
      [&_code]:text-[.9em] [&_:not(pre)>code]:rounded [&_:not(pre)>code]:bg-accent [&_:not(pre)>code]:px-1
      [&_table]:w-full [&_table]:text-base [&_:is(td,th)]:border-b [&_:is(td,th)]:py-2 [&_:is(td,th)]:pr-4 [&_th]:text-left
      [&_.passage]:rounded-sm [&_.passage]:bg-selection/10"
    >
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        rehypePlugins={[positions]}
        components={{
          a({ href, children }) {
            const file = destination(files, path, href ?? "")
            return file && file !== path ? (
              <button
                type="button"
                className="inline text-left text-selection underline-offset-3 hover:underline"
                title={file}
                onClick={() => follow(file)}
              >
                {children}
              </button>
            ) : (
              <span title={href}>{children}</span>
            )
          },
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="my-4 overflow-auto">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {markdown}
      </Markdown>
      {description && (
        <details className="mt-10 border-t pt-4 text-base text-muted-foreground">
          <summary className="font-medium">Skill description</summary>
          <p>{description}</p>
        </details>
      )}
    </article>
  )
})
