// The pages of one skill: its promptware at five levels of zoom, from the skill to its source

import { useMemo, useState, type ReactNode } from "react"
import { Content, usePref } from "babavoss/ui"
import { cameFromOf, primitivePlaceOf, stepsOf, targetsOf } from "../../core/skill-steps.ts"
import { docOf, parseZoom, scopeOf, type Zoom } from "../../core/zoom.ts"
import { useStudio } from "../../tab/context.ts"
import { useSkill } from "../../voss/use-skill.ts"
import { Crumb, PageBar } from "../studio-page.tsx"
import { FramingLevel } from "./framing.tsx"
import { CameFromContext, Run } from "./parts.tsx"
import { PrimitiveLevel } from "./primitive.tsx"
import { RethinkLevel } from "./rethink.tsx"
import { SkillLevel } from "./skill.tsx"
import { SkillTools } from "./skill-tools.tsx"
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

export function SkillPage() {
  const { api, home, navigate, refreshHome, route, skillEntries } = useStudio()
  const [dim, setDim] = usePref<boolean>("babavoss.skills.dimMechanics", true)
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null)
  const previous = usePrevious(route)
  const zoom = useMemo<Zoom>(() => parseZoom(route) ?? { kind: "home", level: 1 }, [route])
  const slug = zoom.kind === "home" ? undefined : zoom.slug
  const { skill, refresh } = useSkill(api, home.slug, slug)

  const steps = useMemo(() => stepsOf(zoom, skill), [zoom, skill])
  const targets = useMemo(() => targetsOf(steps, skill), [steps, skill])
  const cameFrom = useMemo(() => cameFromOf(previous, zoom, skill), [previous, zoom, skill])
  const place = useMemo(() => primitivePlaceOf(zoom, skill), [zoom, skill])
  useZoomKeys({ steps, targets, level: zoom.level, primitive: place, stageEl })

  // Zoom crumbs below the skill; the page bar already names the home and the skill.
  const subSteps = steps.slice(2)
  const headerNav: ReactNode = subSteps.length > 0 && (
    <>
      {subSteps.slice(0, -1).map((step) => (
        <Crumb key={step.route} label={step.label} onClick={() => navigate(step.route)} />
      ))}
      <Crumb label={<Run text={subSteps[subSteps.length - 1]!.label} />} />
    </>
  )

  const doc = zoom.kind === "source" && skill ? docOf(skill.files, zoom.doc) ?? skill.files[0] : undefined

  const headerTools: ReactNode = zoom.level > 1 && (
    <SkillTools
      skill={skill}
      entry={skillEntries.find((e) => e.skill === slug)}
      isSource={zoom.kind === "source"}
      doc={doc}
      dim={dim}
      targets={targets}
      level={zoom.level}
      onDim={setDim}
      onRescan={() => {
        void refreshHome()
        if (slug) {
          void refresh(slug)
        }
      }}
    />
  )

  let body: ReactNode

  if (zoom.kind === "home") {
    body = null
  } else if (!skill) {
    body = (
      <Content.Prose>
        <p className="text-body text-muted-foreground">Loading {zoom.slug}…</p>
      </Content.Prose>
    )
  } else if (zoom.kind === "skill") {
    body = <SkillLevel skill={skill} />
  } else if (zoom.kind === "rethink") {
    body = <RethinkLevel skill={skill} />
  } else if (zoom.kind === "framing") {
    const scope = scopeOf(skill, zoom.framing)
    body = scope ? (
      <FramingLevel skill={skill} scope={scope} />
    ) : (
      <Content.Error title="Framing not found" message={`No framing "${zoom.framing}" in ${skill.slug}`} />
    )
  } else if (zoom.kind === "primitive") {
    body = place ? (
      <PrimitiveLevel
        skill={skill}
        primitive={place.primitive}
        position={place.position}
        previous={place.previous}
        next={place.next}
      />
    ) : (
      <Content.Error title="Primitive not found" message={`No primitive "${zoom.id}" in ${skill.slug}`} />
    )
  } else {
    body = doc ? (
      <SourceLevel skill={skill} doc={doc} line={zoom.line} dim={dim} />
    ) : (
      <Content.Error title="Source not found" message={`No promptware file "${zoom.doc}" in ${skill.slug}`} />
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
