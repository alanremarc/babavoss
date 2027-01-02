// Draws a diagram with Mermaid, in the colors and the type of the theme.
import { useEffect, useState } from "react"
import mermaid from "mermaid"
import { usePalette } from "./appearance.ts"
import { cn } from "./cn.ts"
import { Text } from "./layout.tsx"
import type { DiagramProps } from "./diagram.tsx"
import { useZoom } from "./use-zoom.ts"

/** Mermaid computes with colors and knows only the older ways to write them. */
function colors(at: HTMLElement, dark: boolean) {
  const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!
  const probe = at.appendChild(document.createElement("i"))
  function read(value: string) {
    probe.style.color = value
    pen.fillStyle = getComputedStyle(probe).color
    pen.fillRect(0, 0, 1, 1)
    const [r, g, b] = pen.getImageData(0, 0, 1, 1).data
    return `#${[r, g, b].map((n) => n!.toString(16).padStart(2, "0")).join("")}`
  }
  // A translucent line lands on the surface painted before it, so it comes out as it looks.
  const paper = read("var(--background)")
  const on = (value: string) => (read("var(--background)"), read(value))
  const hues = [255, 155, 75, 310, 25, 200].map((h) => on(dark ? `oklch(0.37 0.07 ${h})` : `oklch(0.9 0.055 ${h})`))
  const found = {
    paper,
    ink: on("var(--foreground)"),
    dim: on("var(--muted-foreground)"),
    line: on("color-mix(in oklab, var(--foreground) 34%, var(--background))"),
    fill: on("var(--muted)"),
    faint: on("color-mix(in oklab, var(--muted) 45%, var(--background))"),
    accent: on("var(--selection)"),
    now: on("color-mix(in oklab, var(--selection) 24%, var(--background))"),
    bad: on("var(--destructive)"),
    wrong: on("color-mix(in oklab, var(--destructive) 20%, var(--background))"),
    hues,
  }
  probe.remove()
  return found
}

function configure(at: HTMLElement, dark: boolean) {
  const { paper, ink, dim, line, fill, faint, accent, now, bad, wrong, hues } = colors(at, dark)
  const each = (name: (n: number) => string, value: (n: number) => string) =>
    Object.fromEntries(Array.from({ length: 12 }, (_, n) => [name(n), value(n)]))
  const hue = (n: number) => hues[n % hues.length]!
  const same = { useMaxWidth: false }
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    fontFamily: getComputedStyle(document.body).fontFamily,
    fontSize: 13,
    themeVariables: {
      darkMode: dark,
      fontSize: "13px",
      background: paper,
      primaryColor: fill,
      primaryTextColor: ink,
      primaryBorderColor: line,
      secondaryColor: faint,
      secondaryTextColor: ink,
      secondaryBorderColor: line,
      tertiaryColor: faint,
      tertiaryTextColor: ink,
      tertiaryBorderColor: line,
      lineColor: dim,
      textColor: ink,
      titleColor: ink,
      clusterBkg: faint,
      clusterBorder: line,
      edgeLabelBackground: paper,
      noteBkgColor: faint,
      noteTextColor: ink,
      noteBorderColor: line,
      rowOdd: paper,
      rowEven: faint,
      pieStrokeColor: paper,
      pieOuterStrokeColor: line,
      archEdgeColor: dim,
      archEdgeArrowColor: dim,
      archGroupBorderColor: line,
      gridColor: line,
      sectionBkgColor: faint,
      sectionBkgColor2: faint,
      altSectionBkgColor: paper,
      taskBkgColor: fill,
      taskBorderColor: line,
      taskTextColor: ink,
      taskTextDarkColor: ink,
      taskTextLightColor: ink,
      taskTextOutsideColor: ink,
      activeTaskBkgColor: now,
      activeTaskBorderColor: accent,
      doneTaskBkgColor: faint,
      doneTaskBorderColor: line,
      critBkgColor: wrong,
      critBorderColor: bad,
      todayLineColor: accent,
      xyChart: {
        backgroundColor: "transparent",
        titleColor: ink,
        xAxisLabelColor: dim,
        xAxisTitleColor: ink,
        xAxisTickColor: line,
        xAxisLineColor: line,
        yAxisLabelColor: dim,
        yAxisTitleColor: ink,
        yAxisTickColor: line,
        yAxisLineColor: line,
        plotColorPalette: [hue(0), accent, ...hues.slice(1)].join(","),
      },
      ...each((n) => "cScale" + n, hue),
      ...each(
        (n) => "cScaleLabel" + n,
        () => ink
      ),
      ...each((n) => "git" + n, hue),
      ...each(
        (n) => "gitBranchLabel" + n,
        () => ink
      ),
      ...each((n) => "pie" + (n + 1), hue),
      ...each((n) => "fillType" + n, hue),
    },
    flowchart: same,
    sequence: same,
    state: same,
    class: same,
    er: same,
    gantt: { ...same, useWidth: 640 },
    journey: same,
    timeline: same,
    mindmap: same,
    pie: same,
    quadrantChart: same,
    xyChart: same,
    sankey: same,
    block: same,
    architecture: same,
    gitGraph: same,
    requirement: same,
    c4: same,
    packet: same,
    kanban: same,
    themeCSS: marks,
  })
}
const shape = ":is(rect, circle, ellipse, polygon, path)"
const marks = `
  .now ${shape} { fill: color-mix(in oklab, var(--selection) 16%, var(--background)) !important; stroke: var(--selection) !important; stroke-width: 1.5px !important }
  .done ${shape} { fill: transparent !important; stroke: var(--border) !important }
  .done :is(.nodeLabel, text, span, p) { color: var(--muted-foreground) !important; fill: var(--muted-foreground) !important }
  .ahead ${shape} { fill: transparent !important; stroke-dasharray: 4 3 !important }
  .bad ${shape} { fill: color-mix(in oklab, var(--destructive) 12%, var(--background)) !important; stroke: var(--destructive) !important }
`

const directions: Record<string, string> = { LR: "TB", RL: "BT", TB: "LR", TD: "LR", BT: "RL" }
/** The same diagram the other way, if its description names a direction. */
function turned(source: string) {
  const other = source.replace(
    /^(\s*(?:(?:flowchart|graph)|stateDiagram(?:-v2)?\s+direction)\s+)(LR|RL|TB|TD|BT)\b/,
    (_, kind: string, way: string) => kind + directions[way]
  )
  return other === source ? undefined : other
}

type Drawing = { svg: string; width: number; height: number }
let count = 0
// Mermaid keeps one configuration for all diagrams, so they are drawn one after another.
let turn: Promise<unknown> = Promise.resolve()
function draw(source: string, palette: "light" | "dark", at: HTMLElement): Promise<Drawing> {
  const next = turn.then(async () => {
    await document.fonts.ready
    configure(at, palette === "dark")
    // It measures its text on the page. Nobody sees that, and it moves nothing.
    const bench = document.body.appendChild(document.createElement("div"))
    bench.style.cssText = "position:fixed;visibility:hidden;width:1600px;height:0;overflow:hidden"
    try {
      const { svg } = await mermaid.render("voss-diagram-" + ++count, source, bench)
      const root = new DOMParser().parseFromString(svg, "text/html").querySelector("svg")!
      const [, , width = 400, height = 300] = (root.getAttribute("viewBox") ?? "0 0 400 300")
        .split(/[\s,]+/)
        .map(Number)
      root.removeAttribute("width")
      root.removeAttribute("height")
      root.setAttribute("style", `max-width:${width}px;max-height:${height}px;aspect-ratio:${width}/${height}`)
      return { svg: root.outerHTML, width, height }
    } finally {
      bench.remove()
    }
  })
  turn = next.catch(() => {})
  return next
}

export default function DiagramView({ label, children, turn = false }: DiagramProps) {
  const palette = usePalette()
  const [drawn, setDrawn] = useState<{ ways: Drawing[]; mistake?: string }>({ ways: [] })
  const [box, setBox] = useState({ width: 0, height: 0 })
  const { place, view, zoomed, bind } = useZoom({ inPage: true })
  useEffect(() => {
    let current = true
    // The diagram before this one stays until this one is there.
    const other = turn && turned(children)
    Promise.all([children, ...(other ? [other] : [])].map((way) => draw(way, palette, place.current!))).then(
      (ways) => current && setDrawn({ ways }),
      (e: unknown) => current && setDrawn({ ways: [], mistake: e instanceof Error ? e.message : String(e) })
    )
    return () => {
      current = false
    }
  }, [children, palette, turn])
  useEffect(() => {
    const el = place.current!
    const observer = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const scale = (d: Drawing) => Math.min(1, box.width / d.width, box.height / d.height)
  const [first, second] = drawn.ways
  // The way it was written wins unless the other one is clearly larger.
  const shown = first && second && scale(second) > scale(first) * 1.15 ? second : first
  return (
    <div
      ref={place}
      {...(shown ? bind : {})}
      className={cn(
        "flex min-h-0 w-full min-w-0 flex-1 flex-col items-center justify-center overflow-hidden",
        zoomed && "cursor-grab touch-none select-none active:cursor-grabbing"
      )}
    >
      {drawn.mistake ? (
        <div className="grid max-h-full max-w-full gap-1 overflow-hidden">
          <Text tone="danger" strong role="alert">
            This diagram has a mistake
          </Text>
          <pre className="text-xs whitespace-pre-wrap text-muted-foreground">{drawn.mistake}</pre>
        </div>
      ) : (
        shown && (
          <div
            role="img"
            aria-label={label}
            className="flex min-h-0 w-full flex-1 items-center justify-center [&>svg]:size-full"
            style={{ transform: view.transform }}
            dangerouslySetInnerHTML={{ __html: shown.svg }}
          />
        )
      )}
    </div>
  )
}
