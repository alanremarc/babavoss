// Live interactive previews for all five Layer 2 `content/*` recipes: Content.Prose, Content.List, Content.Split,
// Content.Stage, and Content.Grid.
import { useState } from "react"
import { CheckCircle2Icon, Code2Icon, CopyIcon, EyeIcon, SparklesIcon, Trash2Icon } from "lucide-react"
import { Button, cn, Content, Frame, Header, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/kit/index.ts"
import { PreviewFrame } from "./preview-box.tsx"

export function ContentProseRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="Prose preview"
        headerNav={<span className="truncate px-1 text-body font-semibold">Release Notes</span>}
        headerTools={<Header.Copy uri="/releases/0.87.1" />}
      >
        <Content.Prose title="v0.87.1" aside="2026-12-09" meta="Measured single column · flat 1px hairlines · zero nested cards">
          <section className="flex flex-col gap-1 border-t pt-3">
            <h3 className="text-meta font-medium text-muted-foreground">Summary</h3>
            <p className="text-body text-foreground">
              Content.Prose keeps reading measure comfortable while scrolling edge-to-edge, separating logical blocks with subtle hairlines and negative space.
            </p>
          </section>
          <section className="flex flex-col border-t pt-3">
            <h3 className="pb-1 text-meta font-medium text-muted-foreground">Metadata</h3>
            <div className="divide-y divide-border/60">
              {[
                ["Package", "babavoss"],
                ["Typecheck", "154 files · 0 errors"],
                ["Bundle", "96 KB gzipped"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 py-2 text-body">
                  <span className="text-muted-foreground">{k}</span>
                  <span className="font-mono text-meta text-foreground tabular-nums">{v}</span>
                </div>
              ))}
            </div>
          </section>
        </Content.Prose>
      </Frame.Sheet>
    </PreviewFrame>
  )
}

const INITIAL_ITEMS = [
  { id: "auth", title: "Session token verification", subtitle: "framework/core/session.ts", status: "pass" as const, time: "14ms" },
  { id: "cas", title: "Per-tab generation CAS", subtitle: "framework/core/runtime/door.ts", status: "pass" as const, time: "42ms" },
  { id: "prefs", title: "Main worktree prefs cache", subtitle: "framework/shell/src/prefs.ts", status: "pass" as const, time: "9ms" },
  { id: "bundle", title: "Virtual UI bundle size", subtitle: "framework/shell/src/hosting.ts", status: "warn" as const, time: "310ms" },
]

export function ContentListRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [items, setItems] = useState(INITIAL_ITEMS)
  const [activeId, setActiveId] = useState<string>("cas")

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="List preview"
        headerNav={<span className="truncate px-1 text-body font-semibold">Checks</span>}
        headerTools={<Header.Copy uri={`/checks/${activeId}`} />}
      >
        <Content.List>
          {items.map((item) => (
            <Content.Row
              key={item.id}
              active={item.id === activeId}
              leading={
                <CheckCircle2Icon
                  aria-hidden
                  className={cn("size-glyph", item.status === "pass" ? "text-success" : "text-warning")}
                />
              }
              title={item.title}
              subtitle={item.subtitle}
              meta={item.time}
              drill
              onClick={() => setActiveId(item.id)}
              actions={
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Copy path"
                        onClick={(e) => {
                          e.stopPropagation()
                          void navigator.clipboard?.writeText(item.subtitle).catch(() => {})
                        }}
                      >
                        <CopyIcon />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Copy file path</TooltipContent>
                  </Tooltip>
                  {items.length > 1 && (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label="Dismiss row"
                          onClick={(e) => {
                            e.stopPropagation()
                            setItems((list) => list.filter((x) => x.id !== item.id))
                          }}
                        >
                          <Trash2Icon />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Dismiss</TooltipContent>
                    </Tooltip>
                  )}
                </>
              }
            />
          ))}
        </Content.List>
      </Frame.Sheet>
    </PreviewFrame>
  )
}

export function ContentSplitRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="Split preview"
        headerNav={<span className="truncate px-1 text-body font-semibold">aurora.glsl</span>}
        headerTools={<Header.Copy uri="/shaders/aurora" />}
      >
        <Content.Split
          below={640}
          primaryLabel="Source"
          secondaryLabel="Preview"
          primaryIcon={<Code2Icon aria-hidden />}
          secondaryIcon={<EyeIcon aria-hidden />}
          primary={
            <pre className="min-h-0 flex-1 overflow-auto bg-background p-4 font-mono text-meta leading-relaxed text-foreground">
              {[
                "void mainImage(out vec4 o, vec2 uv) {",
                "  vec2 p = (uv - 0.5) * uScale;",
                "  float wave = sin(p.x * 3.0 + iTime);",
                "  float glow = exp(-abs(p.y - wave * 0.25) * 6.0);",
                "  o = vec4(mix(uBg, uAccent, glow), 1.0);",
                "}",
              ].join("\n")}
            </pre>
          }
          secondary={
            <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden bg-sidebar p-6 text-center">
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 opacity-35"
                style={{
                  backgroundImage: "radial-gradient(circle at 50% 50%, var(--primary), transparent 65%)",
                }}
              />
              <span className="relative text-body font-medium text-foreground">Live preview pane</span>
              <span className="relative mt-1 text-meta text-muted-foreground">Drag divider when wide · switches to icon segments below 640px</span>
            </div>
          }
        />
      </Frame.Sheet>
    </PreviewFrame>
  )
}

export function ContentStageRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [zoom, setZoom] = useState(100)

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="Stage preview"
        headerNav={<span className="truncate px-1 text-body font-semibold">architecture-diagram.html</span>}
        headerTools={<Header.Copy uri="/canvas/architecture-diagram" />}
      >
        <Content.Stage label="Stage specimen">
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
            style={{
              backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            <div
              className="flex flex-col items-center gap-1 rounded-lg border bg-popover px-5 py-4 text-center shadow-xs transition-transform"
              style={{ transform: `scale(${zoom / 100})` }}
            >
              <SparklesIcon aria-hidden className="size-4 text-primary" />
              <span className="text-body font-medium text-foreground">100% Full-bleed Stage</span>
              <span className="text-meta text-muted-foreground">Zero padding · owns every pixel inside the slot</span>
            </div>
            <div className="absolute right-3 bottom-3 flex items-center gap-1 rounded-full border bg-popover/95 px-2 py-0.5 font-mono text-meta text-muted-foreground tabular-nums">
              <button type="button" onClick={() => setZoom((z) => Math.max(75, z - 25))} className="px-1 hover:text-foreground">−</button>
              <span>{zoom}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(150, z + 25))} className="px-1 hover:text-foreground">+</button>
            </div>
          </div>
        </Content.Stage>
      </Frame.Sheet>
    </PreviewFrame>
  )
}

const VARIANTS = [
  { id: "aurora", name: "Aurora", tag: "16ms", tint: "from-primary/20 via-chart-2/15 to-transparent" },
  { id: "metaballs", name: "Metaballs", tag: "12ms", tint: "from-chart-3/25 via-primary/10 to-transparent" },
  { id: "plasma", name: "Warped Plasma", tag: "19ms", tint: "from-chart-4/25 via-chart-1/10 to-transparent" },
  { id: "caustics", name: "Caustics", tag: "14ms", tint: "from-chart-2/25 via-chart-5/10 to-transparent" },
]

export function ContentGridRecipe() {
  const [viewport, setViewport] = useState<"wide" | "narrow">("wide")
  const [picked, setPicked] = useState("aurora")

  return (
    <PreviewFrame viewport={viewport} onViewport={setViewport}>
      <Frame.Sheet
        headerLabel="Grid preview"
        headerNav={<span className="truncate px-1 text-body font-semibold">Shader Variants</span>}
        headerTools={<Header.Copy uri={`/variants/${picked}`} />}
      >
        <Content.Grid minItemWidth="11rem">
          {VARIANTS.map((v) => {
            const active = v.id === picked

            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setPicked(v.id)}
                className={cn(
                  "flex flex-col overflow-hidden rounded-lg border text-start transition-colors outline-none",
                  active ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-foreground/30",
                )}
              >
                <div className={cn("h-24 w-full bg-gradient-to-br bg-sidebar", v.tint)} />
                <div className="flex items-center justify-between gap-2 border-t bg-background px-2.5 py-1.5">
                  <span className="truncate text-body font-medium text-foreground">{v.name}</span>
                  <span className="font-mono text-meta text-muted-foreground tabular-nums">{v.tag}</span>
                </div>
              </button>
            )
          })}
        </Content.Grid>
      </Frame.Sheet>
    </PreviewFrame>
  )
}
