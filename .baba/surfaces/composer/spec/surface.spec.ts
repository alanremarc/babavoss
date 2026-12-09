// Bird's-eye Surface Composer stories and live React Fiber inspector specs.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import composer from "../src/surface.ts"
import { classifyComponent, collectXrayNodes, deriveLayoutFormula, findInspectedNode, pickNodeAtPoint, summarizeTree, type InspectedNode } from "../ui/fiber.ts"

test("discovers every real project surface (excluding composer) and switches bird's-eye preview controls without mutating targets", async () => {
  const { agent, person, world } = story(composer)

  expect(agent.sees()).toMatchObject({
    title: "Composer",
    panelTab: "structure",
    viewport: "wide",
    xray: false,
  })

  await world.send((c: { kind: string }) => c.kind === "watch-project", {
    kind: "targets",
    targets: [
      { id: "canvas", source: "./.baba/surfaces/canvas", description: "HTML canvases", url: "/_s/canvas/" },
      { id: "shaders", source: "./.baba/surfaces/shaders", description: "GLSL preview", url: "/_s/shaders/" },
    ],
  })

  expect(agent.sees()).toMatchObject({
    target: "canvas",
    targets: [
      { id: "canvas", url: "/_s/canvas/" },
      { id: "shaders", url: "/_s/shaders/" },
    ],
  })

  expect(await agent.call("/", "select_target", { target: "shaders" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ target: "shaders" })
  expect(await agent.call("/", "select_target", { target: "composer" })).toMatchObject({ outcome: "refused" })

  expect(await person.call("/", "set_preview", { name: "viewport", value: "narrow" })).toMatchObject({ outcome: "written" })
  expect(await person.call("/", "set_preview", { name: "xray", value: "true" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ viewport: "narrow", xray: true })
})

test("quiet report_tree telemetry exposes real mounted layout formula and custom components at /tree", async () => {
  const { agent, person } = story(composer)
  const tree: InspectedNode[] = [
    {
      id: "0",
      name: "Canvas",
      kind: "custom",
      props: {},
      rect: { x: 0, y: 0, width: 800, height: 600 },
      children: [
        {
          id: "0.0",
          name: "FrameSplit",
          kind: "frame",
          props: { id: "canvas", side: "left" },
          rect: { x: 0, y: 0, width: 800, height: 600 },
          children: [
            { id: "0.0.0", name: "SidebarTree", kind: "slot", props: {}, rect: { x: 0, y: 32, width: 180, height: 568 }, children: [] },
            { id: "0.0.1", name: "HeaderBar", kind: "slot", props: {}, rect: { x: 180, y: 0, width: 620, height: 32 }, children: [] },
            {
              id: "0.0.2",
              name: "ContentStage",
              kind: "slot",
              props: {},
              rect: { x: 180, y: 32, width: 620, height: 568 },
              children: [{ id: "0.0.2.0", name: "Document", kind: "custom", props: {}, rect: { x: 180, y: 32, width: 620, height: 568 }, children: [] }],
            },
          ],
        },
      ],
    },
  ]
  const formula = deriveLayoutFormula(tree)
  const summary = summarizeTree(tree)

  expect(formula).toBe("Frame.Split = Sidebar.Tree + Header.Bar + Content.Stage")
  expect(collectXrayNodes(tree).map((n) => n.name)).toEqual(["Canvas", "FrameSplit", "SidebarTree", "HeaderBar", "ContentStage", "Document"])

  expect(await person.call("/", "report_tree", { formula, summaryJson: JSON.stringify(summary), treeJson: JSON.stringify(tree) })).toMatchObject({
    outcome: "written",
  })
  expect(agent.sees("/tree")).toMatchObject({
    layoutFormula: "Frame.Split = Sidebar.Tree + Header.Bar + Content.Stage",
    summary: { total: 6, frames: 1, slots: 3, kit: 0, custom: 2, customNames: ["Canvas", "Document"] },
  })
})

test("fiber classifier and hit-tester identify L1 frames, L2 slots, kit controls, and custom components", () => {
  expect(classifyComponent("FrameSplit")).toBe("frame")
  expect(classifyComponent("SidebarTabs")).toBe("slot")
  expect(classifyComponent("HeaderMenu")).toBe("slot")
  expect(classifyComponent("ContextMenu")).toBe("kit")
  expect(classifyComponent("Document")).toBe("custom")

  const tree: InspectedNode[] = [
    {
      id: "0",
      name: "FrameSplit",
      kind: "frame",
      props: {},
      rect: { x: 0, y: 0, width: 600, height: 400 },
      children: [{ id: "0.0", name: "Document", kind: "custom", props: {}, rect: { x: 200, y: 40, width: 400, height: 360 }, children: [] }],
    },
  ]

  expect(pickNodeAtPoint(tree, 300, 120)?.name).toBe("Document")
  expect(findInspectedNode(tree, "0.0")?.name).toBe("Document")
})
