// Design Guide — interactive 2-level Layout Composer / Mock Builder.
// Both the person (via the right-hand Composer toolbar) and the agent (via actions) can pick Layer 1 (`frame/*`) and
// Layer 2 slot layouts (`sidebar/*`, `content/*`, `header/bar`, `toolbar/floating`) and see the live composed mock
// alongside each layout's Good at, Bad at, and Contract.
import { action, detail, surface, view, type Update } from "babavoss/core/index.ts"
import {
  CONTENT_LAYOUTS,
  contentOf,
  frameOf,
  FRAMES,
  HEADER_SPEC,
  SIDEBAR_LAYOUTS,
  sidebarOf,
  TOOLBAR_SPEC,
  type ContentId,
  type FrameId,
  type SidebarId,
  type SlotId,
} from "./recipes.ts"

export type Model = {
  frame: FrameId
  sidebar: SidebarId
  content: ContentId
  headerDrill: boolean
  toolbarSelected: boolean
  viewport: "wide" | "narrow"
  side: "left" | "right"
  focusedSlot: "frame" | SlotId
}

const isFrame = (v: string): v is FrameId => FRAMES.some((f) => f.id === v)
const isSidebar = (v: string): v is SidebarId => SIDEBAR_LAYOUTS.some((s) => s.id === v)
const isContent = (v: string): v is ContentId => CONTENT_LAYOUTS.some((c) => c.id === v)

const defaultModel = (): Model => ({
  frame: "split",
  sidebar: "tree",
  content: "prose",
  headerDrill: false,
  toolbarSelected: true,
  viewport: "wide",
  side: "left",
  focusedSlot: "content",
})

export function formulaOf(m: Model): string {
  if (m.frame === "split") return `frame/split = sidebar/${m.sidebar} + header/bar + content/${m.content}`
  if (m.frame === "canvas") return `frame/canvas = content/stage + sidebar/${m.sidebar} + toolbar/floating`

  return `frame/sheet = header/bar + content/${m.content}`
}

const slotsOf = (m: Model): Record<string, string> => {
  if (m.frame === "split") return { sidebar: `sidebar/${m.sidebar}`, header: "header/bar", content: `content/${m.content}` }
  if (m.frame === "canvas") return { stage: "content/stage", panel: `sidebar/${m.sidebar}`, toolbar: "toolbar/floating" }

  return { header: "header/bar", content: `content/${m.content}` }
}

const setFrame = action({
  name: "set_frame",
  description: "choose Layer 1 frame",
  subject: {},
  inputs: { frame: { type: "string", choices: ["split", "canvas", "sheet"] as const } },
  update: (m: Model, { frame }): Update<Model, never> => {
    const spec = frameOf(frame)
    const focusedSlot = m.focusedSlot === "frame" || spec.slots.includes(m.focusedSlot) ? m.focusedSlot : spec.slots[0]!
    const sidebar = frame === "canvas" && m.frame !== "canvas" && m.sidebar === "tree" ? "inspector" : m.sidebar

    return { model: { ...m, frame, sidebar, focusedSlot } }
  },
})

const setSlot = action({
  name: "set_slot",
  description: "choose a Layer 2 layout for a slot of the active frame",
  subject: {},
  inputs: { slot: "string", layout: "string" },
  update: (m: Model, { slot, layout }): Update<Model, never> => {
    const spec = frameOf(m.frame)

    if (!spec.slots.includes(slot as SlotId)) return { refused: `frame/${m.frame} has no ${slot} slot (slots: ${spec.slots.join(", ")})` }
    if (slot === "sidebar" || slot === "panel") {
      if (!isSidebar(layout)) return { refused: `sidebar layout must be one of: ${SIDEBAR_LAYOUTS.map((s) => s.id).join(", ")}` }

      return { model: { ...m, sidebar: layout, focusedSlot: slot } }
    }
    if (slot === "content") {
      if (!isContent(layout)) return { refused: `content layout must be one of: ${CONTENT_LAYOUTS.map((c) => c.id).join(", ")}` }

      return { model: { ...m, content: layout, focusedSlot: "content" } }
    }

    return { refused: `slot ${slot} is fixed to ${slot === "stage" ? "content/stage" : slot === "header" ? "header/bar" : "toolbar/floating"}` }
  },
})

const setOption = action({
  name: "set_option",
  description: "adjust preview viewport, side, drill state, or focused slot",
  subject: {},
  inputs: { name: "string", value: "string" },
  update: (m: Model, { name, value }): Update<Model, never> => {
    if (name === "viewport" && (value === "wide" || value === "narrow")) return { model: { ...m, viewport: value } }
    if (name === "side" && (value === "left" || value === "right")) return { model: { ...m, side: value } }
    if (name === "headerDrill" && (value === "true" || value === "false")) return { model: { ...m, headerDrill: value === "true" } }
    if (name === "toolbarSelected" && (value === "true" || value === "false")) return { model: { ...m, toolbarSelected: value === "true" } }
    if (name === "focusedSlot") {
      const spec = frameOf(m.frame)

      if (value === "frame" || spec.slots.includes(value as SlotId)) return { model: { ...m, focusedSlot: value as Model["focusedSlot"] } }

      return { refused: `slot ${value} is not part of frame/${m.frame}` }
    }

    return { refused: `invalid option ${name}=${value}` }
  },
})

const pages = view<Model, never>([setFrame, setSlot, setOption], {
  "/": (m) => ({
    title: "Layout Composer",
    formula: formulaOf(m),
    frame: m.frame,
    sidebar: m.sidebar,
    content: m.content,
    slots: slotsOf(m),
    viewport: m.viewport,
    side: m.side,
    headerDrill: m.headerDrill,
    toolbarSelected: m.toolbarSelected,
    focusedSlot: m.focusedSlot,
    set_frame: setFrame.bind({}),
    set_slot: setSlot.bind({}),
    set_option: setOption.bind({}),
    catalogue: detail({ at: "/catalogue" }),
  }),
  "/catalogue": () => ({
    frames: FRAMES.map((f) => ({ ...f, slots: [...f.slots] })),
    sidebar: SIDEBAR_LAYOUTS.map((s) => ({ ...s })),
    content: CONTENT_LAYOUTS.map((c) => ({ ...c })),
    header: { ...HEADER_SPEC },
    toolbar: { ...TOOLBAR_SPEC },
  }),
})

export default surface<Model, never, never>({
  description: "Interactive 2-level Layout Composer & Design Guide: pick a Layer 1 frame (split, canvas, sheet) and fill its Layer 2 slots (sidebar/*, content/*, header/bar, toolbar/floating) live with contracts. Use when designing or previewing a surface layout.",
  init: defaultModel,
  restore: (saved) => {
    const s = saved as Partial<Model> | undefined
    const d = defaultModel()

    if (!s || typeof s !== "object") return d

    const frame = typeof s.frame === "string" && isFrame(s.frame) ? s.frame : d.frame
    const sidebar = typeof s.sidebar === "string" && isSidebar(s.sidebar) ? s.sidebar : d.sidebar
    const content = typeof s.content === "string" && isContent(s.content) ? s.content : d.content
    const viewport = s.viewport === "narrow" ? "narrow" : "wide"
    const side = s.side === "right" ? "right" : "left"
    const spec = frameOf(frame)
    const focusedSlot = s.focusedSlot === "frame" || (typeof s.focusedSlot === "string" && spec.slots.includes(s.focusedSlot as SlotId)) ? (s.focusedSlot as Model["focusedSlot"]) : spec.slots[0]!

    return {
      frame,
      sidebar,
      content,
      headerDrill: Boolean(s.headerDrill),
      toolbarSelected: s.toolbarSelected !== false,
      viewport,
      side,
      focusedSlot,
    }
  },
  update: (m, message) => (message.kind === "call" ? pages.update(m, message) : { model: m }),
  view: pages.view,
  run: async () => {},
  failed: () => {
    throw new Error("the guide runs no commands")
  },
})

export { contentOf, frameOf, sidebarOf }
