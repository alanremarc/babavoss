// Surface Composer stories and React Fiber tree classifier/picker specs.
import { expect, test } from "bun:test"
import { story } from "babavoss/core/index.ts"
import composer from "../src/surface.ts"
import { classifyComponent, findInspectedNode, pickNodeAtPoint, summarizeTree, type InspectedNode } from "../ui/fiber.ts"

test("starts on non-recursive sandbox target, discovers project surfaces from baba.json, and composes layouts & advanced features live", async () => {
  const { agent, person, world } = story(composer)

  expect(agent.sees()).toMatchObject({
    title: "Surface Composer",
    target: "sandbox",
    frame: "split",
    sidebar: "tree",
    content: "stage",
    features: { sidebarTabs: true, fileMenu: true, nestedToolbar: true, contextMenu: true },
  })

  // World manifest watcher discovers real surfaces (excluding composer itself to prevent recursion).
  await world.send((c: { kind: string }) => c.kind === "watch-manifest", { kind: "targets", targets: ["canvas", "shaders"] })
  expect(agent.sees()).toMatchObject({
    targets: [
      { id: "sandbox", url: "/_s/composer/sandbox", kind: "self" },
      { id: "canvas", url: "/_s/canvas/", kind: "surface" },
      { id: "shaders", url: "/_s/shaders/", kind: "surface" },
    ],
  })

  // Selecting a real surface switches target; unknown targets are refused cleanly.
  expect(await agent.call("/", "select_target", { target: "canvas" })).toMatchObject({ outcome: "written" })
  expect(agent.sees()).toMatchObject({ target: "canvas" })
  expect(await agent.call("/", "select_target", { target: "composer" })).toMatchObject({ outcome: "refused" })

  // Blueprint & advanced feature controls update both / and /sandbox views.
  expect(await person.call("/", "set_frame", { frame: "canvas" })).toMatchObject({ outcome: "written" })
  expect(await person.call("/", "set_feature", { feature: "sidebarTabs", enabled: false })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/sandbox")).toMatchObject({
    frame: "canvas",
    features: { sidebarTabs: false, fileMenu: true, nestedToolbar: true, contextMenu: true },
  })
})

test("quiet report_tree telemetry exposes the real mounted component tree (frames, slots, kit, custom) at /tree", async () => {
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
            { id: "0.0.0", name: "FolderBranches", kind: "custom", props: { depth: 1 }, rect: { x: 0, y: 32, width: 180, height: 200 }, children: [] },
            { id: "0.0.1", name: "Document", kind: "custom", props: {}, rect: { x: 180, y: 32, width: 620, height: 568 }, children: [] },
          ],
        },
      ],
    },
  ]
  const summary = summarizeTree(tree)

  expect(await person.call("/", "report_tree", { summaryJson: JSON.stringify(summary), treeJson: JSON.stringify(tree) })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/tree")).toMatchObject({
    summary: { total: 4, frames: 1, slots: 0, kit: 0, custom: 3, customNames: ["Canvas", "FolderBranches", "Document"] },
  })
  expect(await agent.call("/", "select_node", { nodeId: "0.0.1" })).toMatchObject({ outcome: "written" })
  expect(agent.sees("/tree")).toMatchObject({ selectedNodeId: "0.0.1" })
})

test("fiber classifier and hit-tester distinguish L1 frames, L2 slots, kit primitives, and custom surface components", () => {
  expect(classifyComponent("FrameSplit")).toBe("frame")
  expect(classifyComponent("SidebarTabs")).toBe("slot")
  expect(classifyComponent("ContentTable")).toBe("slot")
  expect(classifyComponent("HeaderMenu")).toBe("slot")
  expect(classifyComponent("ContextMenu")).toBe("kit")
  expect(classifyComponent("PipelineStage")).toBe("custom")
  expect(classifyComponent("FolderBranches")).toBe("custom")

  const tree: InspectedNode[] = [
    {
      id: "0",
      name: "FrameSplit",
      kind: "frame",
      props: {},
      rect: { x: 0, y: 0, width: 600, height: 400 },
      children: [
        { id: "0.0", name: "PipelineStage", kind: "custom", props: {}, rect: { x: 200, y: 40, width: 400, height: 360 }, children: [] },
      ],
    },
  ]

  expect(pickNodeAtPoint(tree, 300, 120)?.name).toBe("PipelineStage")
  expect(pickNodeAtPoint(tree, 50, 20)?.name).toBe("FrameSplit")
  expect(findInspectedNode(tree, "0.0")?.name).toBe("PipelineStage")
})
