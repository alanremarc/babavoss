// Tests for Kit L1/L2 layout primitives (`framework/kit/layouts/`): verifies `data-baba-layout` and
// `data-baba-layout-level` markers, `:root[data-side]` auto-following in Frame.Split/Frame.Canvas,
// Content.Table sorting and secondary column markup, and empty/error states.
import { afterEach, describe, expect, it } from "bun:test"
import type { ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Content, Frame, Header, Sidebar, Toolbar, TooltipProvider, type TableColumn } from "../../framework/kit/index.ts"

const render = (node: ReactNode) => renderToStaticMarkup(<TooltipProvider>{node}</TooltipProvider>)
const originalDocument = globalThis.document

const setDocumentSide = (side: "left" | "right" | undefined) => {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { documentElement: { dataset: side ? { side } : {} } },
  })
}

afterEach(() => {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: originalDocument,
  })
})

describe("kit L1 frame layouts", () => {
  it("stamps data-baba-layout and L1 level on Frame.Split, Frame.Sheet, and Frame.Canvas", () => {
    const split = render(
      <Frame.Split sidebarTitle="Explorer" sidebar={<div>Tree</div>} headerNav={<Header.Title>Home</Header.Title>}>
        <Content.Prose>Body</Content.Prose>
      </Frame.Split>,
    )
    const sheet = render(
      <Frame.Sheet headerNav={<Header.Title>Sheet</Header.Title>}>
        <Content.Prose>Sheet body</Content.Prose>
      </Frame.Sheet>,
    )
    const canvas = render(
      <Frame.Canvas identity={<span>Board</span>} panel={<div>Inspector</div>} toolbar={<button type="button">Tool</button>}>
        <div>Stage</div>
      </Frame.Canvas>,
    )

    expect(split).toContain('data-baba-layout="Frame.Split"')
    expect(split).toContain('data-baba-layout-level="L1"')
    expect(split).toContain('data-baba-layout="Header.Bar"')
    expect(split).toContain('data-baba-layout-level="L2"')

    expect(sheet).toContain('data-baba-layout="Frame.Sheet"')
    expect(sheet).toContain('data-baba-layout-level="L1"')
    expect(sheet).toContain('data-baba-layout="Header.Bar"')

    expect(canvas).toContain('data-baba-layout="Frame.Canvas"')
    expect(canvas).toContain('data-baba-layout-level="L1"')
  })

  it("auto-follows :root[data-side] in Frame.Split and Frame.Canvas while respecting explicit side overrides", () => {
    setDocumentSide("right")

    const splitAuto = render(
      <Frame.Split sidebarTitle="Files" sidebar={<div>List</div>} open>
        <div>Main</div>
      </Frame.Split>,
    )
    const splitOverride = render(
      <Frame.Split sidebarTitle="Files" sidebar={<div>List</div>} side="left" open>
        <div>Main</div>
      </Frame.Split>,
    )
    const canvasAuto = render(
      <Frame.Canvas panel={<div>Props</div>} open onToggle={() => {}}>
        <div>Stage</div>
      </Frame.Canvas>,
    )
    const canvasOverride = render(
      <Frame.Canvas panel={<div>Props</div>} side="left" open onToggle={() => {}}>
        <div>Stage</div>
      </Frame.Canvas>,
    )

    expect(splitAuto.indexOf('role="toolbar"')).toBeLessThan(splitAuto.indexOf("<nav"))
    expect(splitOverride.indexOf("<nav")).toBeLessThan(splitOverride.indexOf('role="toolbar"'))
    expect(canvasAuto).toContain("right-3")
    expect(canvasOverride).toContain("left-3")
  })
})

describe("kit L2 sidebar, header, and toolbar layouts", () => {
  it("stamps data-baba-layout and L2 level on Sidebar.Tree, Sidebar.List, Sidebar.Section, and Sidebar.Tabs", () => {
    const tree = render(
      <Sidebar.Tree label="Files">
        <Sidebar.Group label="src">
          <Sidebar.Item label="index.ts" active />
        </Sidebar.Group>
      </Sidebar.Tree>,
    )
    const list = render(
      <Sidebar.List query="abc" onQuery={() => {}}>
        <Sidebar.Item label="Run #1" status="ok" />
      </Sidebar.List>,
    )
    const section = render(
      <Sidebar.Section title="Layout">
        <div>Controls</div>
      </Sidebar.Section>,
    )
    const tabs = render(
      <Sidebar.Tabs
        tabs={[
          { id: "tree", label: "Tree" },
          { id: "props", label: "Props", badge: 2 },
        ]}
        value="tree"
        onChange={() => {}}
      >
        <div>Active tab</div>
      </Sidebar.Tabs>,
    )

    expect(tree).toContain('data-baba-layout="Sidebar.Tree"')
    expect(tree).toContain('data-baba-layout-level="L2"')
    expect(tree).toContain("index.ts")

    expect(list).toContain('data-baba-layout="Sidebar.List"')
    expect(list).toContain('data-baba-layout-level="L2"')
    expect(list).toContain("Run #1")

    expect(section).toContain('data-baba-layout="Sidebar.Section"')
    expect(section).toContain('data-baba-layout-level="L2"')
    expect(section).toContain("Layout")

    expect(tabs).toContain('data-baba-layout="Sidebar.Tabs"')
    expect(tabs).toContain('data-baba-layout-level="L2"')
    expect(tabs).toContain("Props")
  })

  it("stamps data-baba-layout and L2 level on Header.Bar and Toolbar.Floating", () => {
    const header = render(
      <Header.Bar label="Page actions">
        <Header.Title status="ok" meta="v1">
          Overview
        </Header.Title>
        <Header.Spacer />
      </Header.Bar>,
    )
    const toolbar = render(
      <Toolbar.Floating label="Canvas tools">
        <button type="button">Select</button>
        <Toolbar.Divider />
        <button type="button">Pan</button>
      </Toolbar.Floating>,
    )

    expect(header).toContain('data-baba-layout="Header.Bar"')
    expect(header).toContain('data-baba-layout-level="L2"')
    expect(header).toContain("Overview")

    expect(toolbar).toContain('data-baba-layout="Toolbar.Floating"')
    expect(toolbar).toContain('data-baba-layout-level="L2"')
    expect(toolbar).toContain('aria-label="Canvas tools"')
  })
})

describe("kit L2 content layouts", () => {
  type Row = { id: string; name: string; count: number; owner: string }

  const rows: Row[] = [
    { id: "b", name: "Beta", count: 30, owner: "Ada" },
    { id: "a", name: "Alpha", count: 10, owner: "Grace" },
    { id: "c", name: "Gamma", count: 20, owner: "Linus" },
  ]
  const columns: TableColumn<Row>[] = [
    { id: "name", header: "Name", cell: (r) => r.name, priority: "primary", sortValue: (r) => r.name },
    { id: "count", header: "Count", cell: (r) => r.count, align: "right", mono: true, sortValue: (r) => r.count },
    { id: "owner", header: "Owner", cell: (r) => r.owner, priority: "secondary" },
  ]

  it("stamps data-baba-layout and L2 level on Content.Prose, Content.List, Content.Split, Content.Stage, and Content.Grid", () => {
    const prose = render(
      <Content.Prose title="Design" aside="v2" meta="Updated today">
        <p>Spec paragraph</p>
      </Content.Prose>,
    )
    const list = render(
      <Content.List>
        <Content.Row title="Build" subtitle="Passing" meta="12ms" drill />
      </Content.List>,
    )
    const split = render(<Content.Split primary={<div>Code</div>} secondary={<div>Preview</div>} />)
    const stage = render(<Content.Stage label="Viewport">Canvas</Content.Stage>)
    const grid = render(
      <Content.Grid>
        <div>Card 1</div>
      </Content.Grid>,
    )

    expect(prose).toContain('data-baba-layout="Content.Prose"')
    expect(prose).toContain('data-baba-layout-level="L2"')
    expect(prose).toContain("Design")

    expect(list).toContain('data-baba-layout="Content.List"')
    expect(list).toContain('data-baba-layout-level="L2"')
    expect(list).toContain("Build")

    expect(split).toContain('data-baba-layout="Content.Split"')
    expect(split).toContain('data-baba-layout-level="L2"')

    expect(stage).toContain('data-baba-layout="Content.Stage"')
    expect(stage).toContain('data-baba-layout-level="L2"')
    expect(stage).toContain('aria-label="Viewport"')

    expect(grid).toContain('data-baba-layout="Content.Grid"')
    expect(grid).toContain('data-baba-layout-level="L2"')
  })

  it("renders Content.Table with defaultSort ordering, sortable headers, secondary columns, and empty fallback", () => {
    const asc = render(
      <Content.Table rows={rows} columns={columns} rowKey={(r) => r.id} defaultSort={{ id: "count", dir: "asc" }} />,
    )
    const desc = render(
      <Content.Table rows={rows} columns={columns} rowKey={(r) => r.id} defaultSort={{ id: "name", dir: "desc" }} />,
    )
    const empty = render(<Content.Table rows={[]} columns={columns} rowKey={(r) => r.id} empty="No rows yet" />)

    expect(asc).toContain('data-baba-layout="Content.Table"')
    expect(asc).toContain('data-baba-layout-level="L2"')
    expect(asc).toContain("Owner")
    expect(asc).toContain("Grace")
    expect(asc.indexOf("Alpha")).toBeLessThan(asc.indexOf("Gamma"))
    expect(asc.indexOf("Gamma")).toBeLessThan(asc.indexOf("Beta"))

    expect(desc.indexOf("Gamma")).toBeLessThan(desc.indexOf("Beta"))
    expect(desc.indexOf("Beta")).toBeLessThan(desc.indexOf("Alpha"))

    expect(empty).toContain('data-baba-layout="Content.Empty"')
    expect(empty).toContain('data-baba-layout-level="L2"')
    expect(empty).toContain("No rows yet")
  })

  it("renders Content.Empty and Content.Error states with layout markers and action slot", () => {
    const empty = render(<Content.Empty>Nothing selected</Content.Empty>)
    const error = render(
      <Content.Error title="Read failed" message="Permission denied" action={<button type="button">Retry</button>} />,
    )

    expect(empty).toContain('data-baba-layout="Content.Empty"')
    expect(empty).toContain('data-baba-layout-level="L2"')
    expect(empty).toContain("Nothing selected")

    expect(error).toContain('data-baba-layout="Content.Error"')
    expect(error).toContain('data-baba-layout-level="L2"')
    expect(error).toContain("Read failed")
    expect(error).toContain("Permission denied")
    expect(error).toContain("Retry")
  })
})
