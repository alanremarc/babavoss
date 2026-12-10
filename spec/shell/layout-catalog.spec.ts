// Layout hierarchy extraction and catalog coverage for Shell Edit Mode's Layouts tab.
import { describe, expect, it } from "bun:test"
import type { InspectedNode } from "../../framework/shell/ui/fiber.ts"
import { extractLayoutHierarchy, LAYOUT_CATALOG, stepLayoutCatalog } from "../../framework/shell/ui/layout-catalog.tsx"

describe("layout catalog & hierarchy", () => {
  it("extracts a minimal L1/L2 hierarchy, collapses adjacent leaf slots, and tracks used catalog ids", () => {
    const fiberTree: InspectedNode[] = [
      {
        id: "n1",
        name: "FilesApp",
        kind: "custom",
        props: {},
        children: [
          {
            id: "n2",
            name: "FrameSplit",
            kind: "frame",
            props: {},
            children: [
              { id: "n3", name: "SidebarTree", kind: "slot", props: {}, children: [] },
              { id: "n4", name: "SidebarSection", kind: "slot", props: {}, children: [] },
              { id: "n5", name: "SidebarSection", kind: "slot", props: {}, children: [] },
              {
                id: "n6",
                name: "CodeViewer",
                kind: "custom",
                props: {},
                children: [{ id: "n7", name: "ContentProse", kind: "slot", props: {}, children: [] }],
              },
            ],
          },
        ],
      },
    ]

    const { tree, used } = extractLayoutHierarchy(fiberTree)

    expect(tree).toHaveLength(1)
    expect(tree[0]!.name).toBe("Frame.Split")
    expect(tree[0]!.level).toBe("L1")
    expect(tree[0]!.children.map((c) => [c.name, c.count])).toEqual([
      ["Sidebar.Tree", 1],
      ["Sidebar.Section", 2],
      ["Content.Prose", 1],
    ])
    expect([...used].sort()).toEqual(["content-prose", "frame-split", "sidebar-section", "sidebar-tree"])
  })

  it("includes every Level 1 frame and core Level 2 content & panel layout", () => {
    const names = new Set(LAYOUT_CATALOG.map((item) => item.name))

    expect([...names]).toEqual(
      expect.arrayContaining([
        "Frame.Split",
        "Frame.Sheet",
        "Frame.Canvas",
        "Content.Prose",
        "Content.List",
        "Content.Table",
        "Content.Split",
        "Content.Grid",
        "Content.Stage",
        "Sidebar.Tree",
        "Sidebar.List",
        "Sidebar.Section",
      ])
    )
  })

  it("steps through the gallery catalog wrapping cleanly at both ends", () => {
    const first = LAYOUT_CATALOG[0]!
    const last = LAYOUT_CATALOG.at(-1)!

    expect(stepLayoutCatalog(first.id, -1).id).toBe(last.id)
    expect(stepLayoutCatalog(last.id, 1).id).toBe(first.id)
    expect(stepLayoutCatalog(first.id, 1).id).toBe(LAYOUT_CATALOG[1]!.id)
  })
})
