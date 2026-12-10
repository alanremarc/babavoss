// Live React 19 Fiber tree inspector for same-origin Baba Voss surface iframes and in-process tab containers.
// Walks the mounted React fiber tree to extract the REAL component hierarchy — distinguishing Layer 1 Frames,
// Layer 2 Slots, Kit primitives, and surface-authored Custom components — along with summarized props and live DOM
// bounding boxes for Figma/DevTools-style X-Ray, hover, and click-to-pick overlays in Shell Edit Mode.
export type ComponentKind = "frame" | "slot" | "kit" | "custom"

export type ComponentRect = {
  x: number
  y: number
  width: number
  height: number
}

export type InspectedNode = {
  id: string
  name: string
  kind: ComponentKind
  props: Record<string, string | number | boolean>
  rect?: ComponentRect
  children: InspectedNode[]
}

export type TreeSummary = {
  total: number
  frames: number
  slots: number
  kit: number
  custom: number
  customNames: string[]
}

const FRAME_NAMES = new Set(["FrameSplit", "FrameCanvas", "FrameSheet"])

const SLOT_NAMES = new Set([
  "SidebarTabs",
  "SidebarTree",
  "SidebarGroup",
  "SidebarItem",
  "SidebarList",
  "SidebarSection",
  "SidebarField",
  "SidebarScrub",
  "ContentProse",
  "ContentList",
  "ContentRow",
  "ContentTable",
  "ContentSplit",
  "ContentStage",
  "ContentGrid",
  "ContentEmpty",
  "ContentError",
  "HeaderBar",
  "HeaderTitle",
  "HeaderMenu",
  "HeaderCrumb",
  "HeaderSegments",
  "HeaderCopy",
  "ToolbarFloating",
  "ToolbarDivider",
])

const KIT_NAMES = new Set([
  "Button",
  "Input",
  "Textarea",
  "Switch",
  "Checkbox",
  "Slider",
  "Select",
  "SelectTrigger",
  "SelectValue",
  "SelectContent",
  "SelectItem",
  "Alert",
  "AlertTitle",
  "AlertDescription",
  "AlertAction",
  "Badge",
  "Empty",
  "EmptyHeader",
  "EmptyTitle",
  "EmptyDescription",
  "Dialog",
  "DialogContent",
  "Popover",
  "PopoverTrigger",
  "PopoverContent",
  "DropdownMenu",
  "DropdownMenuTrigger",
  "DropdownMenuContent",
  "DropdownMenuItem",
  "ContextMenu",
  "ContextMenuTrigger",
  "ContextMenuContent",
  "ContextMenuItem",
  "Tooltip",
  "TooltipTrigger",
  "TooltipContent",
  "Toggle",
  "ToggleGroup",
  "ToggleGroupItem",
  "ResizablePanelGroup",
  "ResizablePanel",
  "ResizableHandle",
  "ThemePicker",
])

const NOISE_NAMES = new Set([
  "SurfaceHost",
  "TabProvider",
  "Ready",
  "TooltipProvider",
  "Failing",
  "Notifications",
  "ShellModals",
  "Primitive",
  "Slot",
  "SlotClone",
  "Slottable",
  "Presence",
  "FocusScope",
  "DismissableLayer",
  "DismissableLayerBranch",
  "RovingFocusGroup",
  "RovingFocusGroupImpl",
  "CollectionProvider",
  "CollectionSlot",
  "CollectionItemSlot",
  "Popper",
  "PopperAnchor",
  "PopperContent",
  "Portal",
  "Menu",
  "MenuAnchor",
  "MenuContent",
  "MenuItem",
  "MenuItemImpl",
  "MenuSub",
  "MenuGroup",
  "TooltipImpl",
  "TooltipPortal",
  "Provider",
  "Consumer",
])

const INTERESTING_PROPS = [
  "id",
  "label",
  "title",
  "side",
  "variant",
  "size",
  "status",
  "active",
  "checked",
  "value",
  "route",
  "uri",
  "tip",
  "count",
  "depth",
  "defaultSize",
  "storageKey",
  "placeholder",
  "stacked",
  "modified",
  "unit",
]

type FiberLike = {
  type: unknown
  tag: number
  stateNode: unknown
  memoizedProps?: Record<string, unknown>
  child: FiberLike | null
  sibling: FiberLike | null
  return: FiberLike | null
}

/** Classifies a React component display name into frame / slot / kit / custom. */
export function classifyComponent(name: string): ComponentKind {
  if (FRAME_NAMES.has(name)) return "frame"
  if (SLOT_NAMES.has(name)) return "slot"
  if (KIT_NAMES.has(name)) return "kit"

  return "custom"
}

function componentName(fiber: FiberLike): string | undefined {
  const { type } = fiber

  if (!type) return undefined
  if (typeof type === "function") {
    const fn = type as { displayName?: string; name?: string }

    return fn.displayName || fn.name || undefined
  }
  if (typeof type === "object") {
    const obj = type as { displayName?: string; render?: { displayName?: string; name?: string }; type?: { displayName?: string; name?: string } }

    return obj.displayName || obj.render?.displayName || obj.render?.name || obj.type?.displayName || obj.type?.name || undefined
  }

  return undefined
}

function isIgnoredName(name: string): boolean {
  if (NOISE_NAMES.has(name)) return true
  if (name.startsWith("Radix.") || name.startsWith("Primitive.") || name.startsWith("Context.") || name.endsWith("Provider") || name.endsWith("Context")) return true
  if (name.endsWith("Icon") || name === "LucideIcon") return true
  if (/^[a-z]/.test(name)) return true

  return false
}

function summarizeProps(raw: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== "object") return {}
  const out: Record<string, string | number | boolean> = {}

  for (const key of INTERESTING_PROPS) {
    const value = raw[key]

    if (typeof value === "string" && value.length <= 64) out[key] = value
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value
    else if (typeof value === "boolean") out[key] = value
  }

  return out
}

function findFirstElement(fiber: FiberLike | null, depth = 0): HTMLElement | null {
  if (!fiber || depth > 24) return null
  if (fiber.stateNode instanceof HTMLElement) return fiber.stateNode

  let child = fiber.child

  while (child) {
    const found = findFirstElement(child, depth + 1)

    if (found) return found
    child = child.sibling
  }

  return null
}

function rectOf(fiber: FiberLike, offsetX = 0, offsetY = 0, scale = 1): ComponentRect | undefined {
  const el = findFirstElement(fiber)

  if (!el) return undefined
  const r = el.getBoundingClientRect()

  if (r.width === 0 && r.height === 0) return undefined

  return {
    x: Math.round((r.x - offsetX) / scale),
    y: Math.round((r.y - offsetY) / scale),
    width: Math.round(r.width / scale),
    height: Math.round(r.height / scale),
  }
}

function fiberFromElement(el: Element | null): FiberLike | null {
  if (!el) return null
  const record = el as unknown as Record<string, unknown>
  const containerKey = Object.keys(record).find((k) => k.startsWith("__reactContainer$"))

  if (containerKey) {
    const container = record[containerKey] as FiberLike | undefined

    if (container) return container
  }

  const fiberKey = Object.keys(record).find((k) => k.startsWith("__reactFiber$"))

  if (fiberKey) return (record[fiberKey] as FiberLike | undefined) ?? null

  return null
}

function walkFiber(start: FiberLike | null, offsetX = 0, offsetY = 0, scale = 1): InspectedNode[] {
  const walk = (fiber: FiberLike | null, pathPrefix: string, depth: number): InspectedNode[] => {
    if (!fiber || depth > 60) return []
    const out: InspectedNode[] = []
    let cur: FiberLike | null = fiber
    let index = 0

    while (cur) {
      const name = componentName(cur)
      const keep = name !== undefined && !isIgnoredName(name)

      if (keep) {
        const id = pathPrefix ? `${pathPrefix}.${index}` : String(index)
        const children = walk(cur.child, id, depth + 1)

        out.push({
          id,
          name,
          kind: classifyComponent(name),
          props: summarizeProps(cur.memoizedProps),
          rect: rectOf(cur, offsetX, offsetY, scale),
          children,
        })
        index++
      } else {
        const lifted = walk(cur.child, pathPrefix, depth + 1)

        for (const node of lifted) {
          out.push(node)
          index++
        }
      }
      cur = cur.sibling
    }

    return out
  }

  return walk(start, "", 0)
}

/** Walks a same-origin iframe's mounted React 19 Fiber tree and returns its real layout & custom component hierarchy. */
export function inspectIframeTree(iframe: HTMLIFrameElement | null): InspectedNode[] {
  if (!iframe) return []
  let doc: Document | null

  try {
    doc = iframe.contentDocument
  } catch {
    return []
  }
  if (!doc) return []

  const rootEl = doc.getElementById("root")
  const root = fiberFromElement(rootEl) ?? fiberFromElement(rootEl?.firstElementChild ?? null)

  if (!root) return []

  return walkFiber(root.child)
}

/** Walks an in-process mounted React container's Fiber tree, normalizing rects relative to `container`. */
export function inspectContainerTree(container: HTMLElement | null, scale = 1): InspectedNode[] {
  if (!container) return []
  const fiber = fiberFromElement(container.firstElementChild)

  if (!fiber) return []
  const rect = container.getBoundingClientRect()

  return walkFiber(fiber, rect.left, rect.top, scale)
}

/** Finds the deepest inspected component whose bounding box contains `(x, y)` inside the stage viewport. */
export function pickNodeAtPoint(nodes: readonly InspectedNode[], x: number, y: number): InspectedNode | undefined {
  let best: { node: InspectedNode; area: number; depth: number } | undefined
  const visit = (list: readonly InspectedNode[], depth: number) => {
    for (const node of list) {
      const r = node.rect

      if (r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) {
        const area = r.width * r.height

        if (!best || depth > best.depth || (depth === best.depth && area < best.area)) {
          best = { node, area, depth }
        }
      }
      visit(node.children, depth + 1)
    }
  }

  visit(nodes, 0)

  return best?.node
}

/** Finds a node by id anywhere in the inspected tree. */
export function findInspectedNode(nodes: readonly InspectedNode[], id: string | undefined): InspectedNode | undefined {
  if (!id) return undefined
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findInspectedNode(node.children, id)

    if (found) return found
  }

  return undefined
}

/** Counts frames, slots, kit controls, and custom components across an inspected tree. */
export function summarizeTree(nodes: readonly InspectedNode[]): TreeSummary {
  let total = 0
  let frames = 0
  let slots = 0
  let kit = 0
  let custom = 0
  const customSet = new Set<string>()
  const visit = (list: readonly InspectedNode[]) => {
    for (const node of list) {
      total++
      if (node.kind === "frame") frames++
      else if (node.kind === "slot") slots++
      else if (node.kind === "kit") kit++
      else {
        custom++
        customSet.add(node.name)
      }
      visit(node.children)
    }
  }

  visit(nodes)

  return { total, frames, slots, kit, custom, customNames: [...customSet] }
}

const PRETTY_NAME: Record<string, string> = {
  FrameSplit: "Frame.Split",
  FrameCanvas: "Frame.Canvas",
  FrameSheet: "Frame.Sheet",
  SidebarTabs: "Sidebar.Tabs",
  SidebarTree: "Sidebar.Tree",
  SidebarList: "Sidebar.List",
  SidebarSection: "Sidebar.Inspector",
  HeaderBar: "Header.Bar",
  ContentProse: "Content.Prose",
  ContentList: "Content.List",
  ContentTable: "Content.Table",
  ContentSplit: "Content.Split",
  ContentStage: "Content.Stage",
  ContentGrid: "Content.Grid",
  ToolbarFloating: "Toolbar.Floating",
}

/** Derives a human-readable layout formula from the real mounted React Fiber tree. */
export function deriveLayoutFormula(nodes: readonly InspectedNode[]): string {
  const frames: string[] = []
  const slots: string[] = []
  const seenFrames = new Set<string>()
  const seenSlots = new Set<string>()

  const visit = (list: readonly InspectedNode[]) => {
    for (const node of list) {
      const pretty = PRETTY_NAME[node.name]

      if (pretty) {
        if (node.kind === "frame" && !seenFrames.has(pretty)) {
          seenFrames.add(pretty)
          frames.push(pretty)
        } else if (node.kind === "slot" && !seenSlots.has(pretty)) {
          seenSlots.add(pretty)
          slots.push(pretty)
        }
      }
      visit(node.children)
    }
  }

  visit(nodes)
  if (!frames.length && !slots.length) return "Custom layout"
  if (!frames.length) return slots.join(" + ")
  if (!slots.length) return frames.join(" · ")

  return `${frames[0]} = ${slots.join(" + ")}`
}

/** Collects key structural nodes (`frame`, top `slot` containers, and `custom` components) with rects for X-Ray view. */
export function collectXrayNodes(nodes: readonly InspectedNode[]): InspectedNode[] {
  const out: InspectedNode[] = []
  const majorSlots = new Set([
    "SidebarTabs",
    "SidebarTree",
    "SidebarList",
    "HeaderBar",
    "ContentProse",
    "ContentList",
    "ContentTable",
    "ContentSplit",
    "ContentStage",
    "ContentGrid",
    "ToolbarFloating",
  ])
  const visit = (list: readonly InspectedNode[]) => {
    for (const node of list) {
      if (node.rect && node.rect.width >= 24 && node.rect.height >= 16) {
        if (node.kind === "frame" || node.kind === "custom" || majorSlots.has(node.name)) out.push(node)
      }
      visit(node.children)
    }
  }

  visit(nodes)

  return out
}
