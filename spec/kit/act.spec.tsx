// Each kit part an author puts `act` on lets its mark through to the element that takes the click: a button, a tree or
// list row, a folder row, a content row and a table row.
import { describe, expect, it } from "bun:test"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Button, Content, Sidebar, TooltipProvider } from "../../framework/kit/index.ts"

const render = (node: ReactNode) => renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)

/** What `act` from babavoss/ui gives a control, for the path it names. */
const acted = (path: string) => ({ onClick: async () => {}, "data-baba-act": JSON.stringify(["/", "open", { path }]) })

/** The element of the markup that carries the mark, as its opening tag. */
const carrier = (html: string, path: string) => {
  const mark = JSON.stringify(["/", "open", { path }]).replaceAll('"', "&quot;")
  const at = html.indexOf(`data-baba-act="${mark}"`)

  if (at < 0) return null

  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1)
}

describe("kit parts carry an act's mark", () => {
  it("on a Button, with or without a tip", () => {
    expect(carrier(render(<Button {...acted("a")}>A</Button>), "a")).toStartWith("<button")
    expect(carrier(render(<Button tip="Open" {...acted("b")} />), "b")).toStartWith("<button")
  })

  it("on a Sidebar.Item in a tree, in a list, and as a link", () => {
    const tree = render(
      <Sidebar.Tree>
        <Sidebar.Item label="a.ts" {...acted("a")} />
      </Sidebar.Tree>,
    )
    const list = render(
      <Sidebar.List>
        <Sidebar.Item label="b.ts" {...acted("b")} />
      </Sidebar.List>,
    )
    const link = render(
      <Sidebar.List>
        <Sidebar.Item label="c.ts" href="#c" {...acted("c")} />
      </Sidebar.List>,
    )

    expect(carrier(tree, "a")).toContain('role="treeitem"')
    expect(carrier(list, "b")).toContain('role="option"')
    expect(carrier(link, "c")).toStartWith("<a")
  })

  it("on a Sidebar.Group's row, which the act's handler toggles", () => {
    const html = render(
      <Sidebar.Tree>
        <Sidebar.Group label="src" open {...acted("src")}>
          <Sidebar.Item label="a.ts" {...acted("src/a.ts")} />
        </Sidebar.Group>
      </Sidebar.Tree>,
    )

    expect(carrier(html, "src")).toContain('data-sidebar-focus="1"')
    expect(carrier(html, "src/a.ts")).toContain('role="treeitem"')
  })

  it("on a Content.Row that takes a click", () => {
    const html = render(
      <Content.List>
        <Content.Row title="One" {...acted("one")} />
      </Content.List>,
    )

    expect(carrier(html, "one")).toStartWith("<button")
  })

  it("on each Content.Table row, told apart by its own arguments", () => {
    const rows = [{ id: "a" }, { id: "b" }]
    const html = render(<Content.Table rows={rows} rowKey={(r) => r.id} columns={[{ id: "id", header: "Id", cell: (r) => r.id }]} act={(r) => acted(r.id)} />)

    expect(carrier(html, "a")).toStartWith("<tr")
    expect(carrier(html, "b")).toStartWith("<tr")
    expect(carrier(html, "a")).toContain('tabindex="0"')
  })
})
