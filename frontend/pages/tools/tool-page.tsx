// The pages of one tool: its promptware at five levels of zoom, from the tool to its source

import { useMemo, useState, type ReactNode } from "react"
import { Content, usePref } from "babavoss/ui"
import { cameFromOf, primitivePlaceOf, stepsOf, targetsOf } from "../../core/tool-steps.ts"
import { docOf, parseZoom, scopeOf, type Zoom } from "../../core/zoom.ts"
import { useStudio } from "../../tab/context.ts"
import { useTool } from "../../voss/use-tool.ts"
import { Crumb, PageBar } from "../studio-page.tsx"
import { FramingLevel } from "./framing.tsx"
import { CameFromContext, Run } from "./parts.tsx"
import { PrimitiveLevel } from "./primitive.tsx"
import { RethinkLevel } from "./rethink.tsx"
import { ToolLevel } from "./tool.tsx"
import { ToolBar } from "./tool-bar.tsx"
import { SourceLevel } from "./source.tsx"
import { useZoomKeys } from "./use-zoom-keys.ts"

/** The route the person came from. */
function usePrevious(route: string): string | undefined {
  const [seen, setSeen] = useState<{ route: string; previous?: string }>({ route })

  if (seen.route !== route) {
    setSeen({ route, previous: seen.route })
  }

  return seen.route === route ? seen.previous : seen.route
}

export function ToolPage() {
  const { api, here, navigate, rescan, route, toolEntries } = useStudio()
  const [dim, setDim] = usePref<boolean>("babavoss.tools.dimMechanics", true)
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null)
  const previous = usePrevious(route)
  const zoom = useMemo<Zoom>(() => parseZoom(route) ?? { kind: "folder", level: 1 }, [route])
  const slug = zoom.kind === "folder" ? undefined : zoom.slug
  const { tool, refresh } = useTool(api, here, slug)

  const steps = useMemo(() => stepsOf(zoom, tool), [zoom, tool])
  const targets = useMemo(() => targetsOf(steps, tool), [steps, tool])
  const cameFrom = useMemo(() => cameFromOf(previous, zoom, tool), [previous, zoom, tool])
  const place = useMemo(() => primitivePlaceOf(zoom, tool), [zoom, tool])
  useZoomKeys({ steps, targets, level: zoom.level, primitive: place, stageEl })

  // Zoom crumbs below the tool; the page bar already names the tool.
  const subSteps = steps.slice(2)
  const headerNav: ReactNode = subSteps.length > 0 && (
    <>
      {subSteps.slice(0, -1).map((step) => (
        <Crumb key={step.route} label={step.label} onClick={() => navigate(step.route)} />
      ))}
      <Crumb label={<Run text={subSteps[subSteps.length - 1]!.label} />} />
    </>
  )

  const doc = zoom.kind === "source" && tool ? docOf(tool.files, zoom.doc) ?? tool.files[0] : undefined

  const headerTools: ReactNode = zoom.level > 1 && (
    <ToolBar
      tool={tool}
      entry={toolEntries.find((e) => e.tool === slug)}
      isSource={zoom.kind === "source"}
      doc={doc}
      dim={dim}
      targets={targets}
      level={zoom.level}
      onDim={setDim}
      onRescan={() => {
        void rescan()
        if (slug) {
          void refresh(slug)
        }
      }}
    />
  )

  let body: ReactNode

  if (zoom.kind === "folder") {
    body = null
  } else if (!tool) {
    body = (
      <Content.Prose>
        <p className="text-body text-muted-foreground">Loading {zoom.slug}…</p>
      </Content.Prose>
    )
  } else if (zoom.kind === "tool") {
    body = <ToolLevel tool={tool} />
  } else if (zoom.kind === "rethink") {
    body = <RethinkLevel tool={tool} />
  } else if (zoom.kind === "framing") {
    const scope = scopeOf(tool, zoom.framing)
    body = scope ? (
      <FramingLevel tool={tool} scope={scope} />
    ) : (
      <Content.Error title="Framing not found" message={`No framing "${zoom.framing}" in ${tool.slug}`} />
    )
  } else if (zoom.kind === "primitive") {
    body = place ? (
      <PrimitiveLevel
        tool={tool}
        primitive={place.primitive}
        position={place.position}
        previous={place.previous}
        next={place.next}
      />
    ) : (
      <Content.Error title="Primitive not found" message={`No primitive "${zoom.id}" in ${tool.slug}`} />
    )
  } else {
    body = doc ? (
      <SourceLevel tool={tool} doc={doc} line={zoom.line} dim={dim} />
    ) : (
      <Content.Error title="Source not found" message={`No promptware file "${zoom.doc}" in ${tool.slug}`} />
    )
  }

  return (
    <CameFromContext.Provider value={cameFrom}>
      <PageBar nav={headerNav} tools={headerTools} />
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
        <div ref={setStageEl} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {body}
        </div>
      </div>
    </CameFromContext.Provider>
  )
}
