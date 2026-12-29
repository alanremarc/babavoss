// Display checkout Markdown without fetching media or executing embedded HTML.
import { memo } from "react"
import Markdown from "react-markdown"
import gfm from "remark-gfm"
import { Prose } from "voss"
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
    <Prose>
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        rehypePlugins={[positions]}
        components={{
          a({ href, children }) {
            const file = destination(files, path, href ?? "")
            return file && file !== path ? (
              <button type="button" className="reference" title={file} onClick={() => follow(file)}>
                {children}
              </button>
            ) : (
              <span title={href}>{children}</span>
            )
          },
          img: ({ alt }) => <span>{alt}</span>,
          table: ({ children }) => (
            <div className="wide">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {markdown}
      </Markdown>
      {description && (
        <details className="description">
          <summary>Skill description</summary>
          <p>{description}</p>
        </details>
      )}
    </Prose>
  )
})
