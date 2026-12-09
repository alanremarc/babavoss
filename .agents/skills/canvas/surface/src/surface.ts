// Canvas lists this worktree's HTML files and renders the chosen document for visual inspection.
import { action, surface, view, type Update } from "babavoss/core/index.ts"
import { PRESETS } from "babavoss/kit/index.ts"
import { documentOf, neutral, type Appearance } from "../document.ts"
import { scan, sources, type Canvas } from "./files.ts"
import { screenshot, type Shot } from "./preview.ts"

type Viewport = Appearance & { width: number; height: number }
type Model = { canvases: Canvas[]; viewport?: Viewport; render?: { canvas: Canvas; result?: Shot; error?: string }; broken?: string }
type Event =
  | { kind: "files"; canvases: Canvas[]; broken?: string }
  | { kind: "rendered"; result: Shot }
  | { kind: "failed"; error: string }
type Command = { kind: "watch" } | { kind: "render"; canvas: Canvas; viewport: Viewport }

const fallback = { ...neutral, width: 900, height: 800 }
const modes = { type: "string", choices: ["light", "dark"] } as const
const widthRange = [0, 3840] as const
const heightRange = [1, 2400] as const

const at = (canvas: Canvas) => `/files/${canvas.source}/${canvas.name}`
const row = (canvas: Canvas) => ({
  at: at(canvas),
  source: canvas.source,
  name: canvas.name,
  file: `${sources[canvas.source]}/${canvas.name}.html`,
})

const find = (model: Model, source: string | undefined, name: string | undefined) =>
  model.canvases.find((canvas) => canvas.source === source && canvas.name === name)

function sections(canvas: Canvas) {
  const ids = new Set<string>()

  new HTMLRewriter().on("section[id]", {
    element(element) {
      const id = element.getAttribute("id")

      if (id && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) ids.add(id)
    },
  }).transform(canvas.html)

  return [...ids].map((id) => ({ id, at: `${at(canvas)}/sections/${id}`, title: id.replaceAll("-", " ") }))
}

const measure = action({
  name: "viewport",
  description: "records the Canvas tab's viewport and appearance for visual checks",
  quiet: true,
  subject: {},
  inputs: {
    width: { type: "number", range: widthRange }, height: { type: "number", range: heightRange }, mode: modes,
    scale: { type: "number", range: [90, 150] }, reduced: "boolean",
    theme: { type: "string", choices: [...PRESETS.map((preset) => preset.id), "dynamic"] }, hue: "number", tint: "number", vivid: "number",
  },
  update(model: Model, { width, height, mode, scale, reduced, theme, hue, tint, vivid }): Update<Model, Command> {
    if (![hue, tint, vivid].every(Number.isFinite)) return { refused: "Theme values must be finite" }

    return { model: { ...model, viewport: { width, height, mode, scale, reduced, theme: theme === "dynamic" ? { hue, tint, vivid } : theme } } }
  },
})

const render = action({
  name: "render",
  description: "captures a PNG with layout diagnostics; width 0 and mode tab use the last visible Canvas viewport",
  subject: { source: "string", name: "string" },
  inputs: { mode: { type: "string", choices: ["tab", "light", "dark"] }, width: { type: "number", range: widthRange } },
  update(model: Model, { source, name, mode, width }): Update<Model, Command> {
    const canvas = find(model, source, name)
    const observed = model.viewport ?? fallback

    if (!canvas) return { refused: "The canvas is gone" }
    if (width > 0 && width < 240) return { refused: "Width must be 0 for the tab or at least 240 CSS pixels" }

    const viewport = { ...observed, width: width || observed.width || fallback.width, mode: mode === "tab" ? observed.mode : mode }

    return { model: { ...model, render: { canvas } }, commands: [{ kind: "render", canvas, viewport }] }
  },
})

const pages = view([measure, render], {
  "/": (model) => ({
    title: "Canvas",
    how: "Lowercase kebab-case .html files (up to 1 MiB) are read live from canvases/ (tracked) or .local/canvases/ (ignored). " +
      "Use self-contained HTML, inline SVG and CSS. A section with a lowercase kebab-case ID has a place of its own.",
    canvases: model.canvases.map(row),
    viewport: model.viewport ?? fallback,
    broken: model.broken,
  }),
  "/viewport": () => ({ measure: measure.bind({}) }),
  "/files/:source/:name": (model, { source, name }) => {
    const canvas = find(model, source, name)

    if (!canvas) return undefined

    const current = model.render
    const working = current && !current.result && !current.error
    const match = current?.canvas.source === canvas.source && current.canvas.name === canvas.name && current.canvas.html === canvas.html

    return {
      ...row(canvas),
      title: canvas.name,
      html: canvas.html,
      sections: sections(canvas),
      ...(match && { preview: current.result, renderError: current.error, rendering: working }),
      ...(!working && { render: render.bind({ source: canvas.source, name: canvas.name }) }),
    }
  },
  "/files/:source/:name/sections/:id": (model, { source, name, id }) => {
    const canvas = find(model, source, name)
    const section = canvas && sections(canvas).find((entry) => entry.id === id)

    return section && { ...section, canvas: row(canvas) }
  },
})

const empty = (): Model => ({ canvases: [] })

export default surface<Model, Event, Command>({
  description: "Show this worktree's HTML canvases in a tab and prepare visual previews. Use when showing a diagram or examining a canvas.",
  init: empty,
  restore: empty,
  start: () => [{ kind: "watch" }],
  session: (command) => command.kind === "watch",
  view: pages.view,
  update(model, message) {
    if (message.kind === "call") return pages.update(model, message)
    if (message.kind === "files") return { model: { ...model, canvases: message.canvases, broken: message.broken } }
    if (!model.render) return { model }

    const { canvas } = model.render

    if (message.kind === "rendered") return {
      model: { ...model, render: { canvas, result: message.result } },
      notices: [{ at: at(canvas), text: `Canvas preview: ${message.result.image}` }],
    }

    return {
      model: { ...model, render: { canvas, error: message.error } },
      notices: [{ at: at(canvas), text: `Canvas render failed: ${message.error}` }],
    }
  },
  async run(command, send, signal) {
    if (command.kind === "render") {
      const { canvas, viewport } = command
      const result = await screenshot(documentOf(canvas.html, viewport), canvas.name, viewport, signal)

      send({ kind: "rendered", result })
      return
    }

    const project = process.env.BABAVOSS_PROJECT_DIR || Bun.fileURLToPath(new URL("../../../../../", import.meta.url))
    let last = ""
    const read = () => {
      let event: Event

      try {
        event = { kind: "files", canvases: scan(project) }
      } catch (error) {
        event = { kind: "files", canvases: [], broken: String(error) }
      }

      const next = JSON.stringify(event)

      if (last === next) return
      last = next
      send(event)
    }

    // Poll both locations so creating, replacing or removing either directory also updates the tab.
    await new Promise<void>((done) => {
      if (signal.aborted) return done()
      read()

      const timer = setInterval(read, 1000)

      signal.addEventListener("abort", () => { clearInterval(timer); done() }, { once: true })
    })
  },
  failed: (_, error) => ({ kind: "failed", error }),
})
