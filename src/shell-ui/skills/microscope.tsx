// 5-level Salience GFM Skill Microscope orchestrator with Header.Crumb, scrubbable Ladder, keyboard zoom, and Baba launcher

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { PlayIcon, RefreshCwIcon, TerminalIcon } from "lucide-react"
import { Button, cn, Content, Frame, Header, usePref } from "babavoss/ui"
import {
  docOf,
  framingKey,
  headlineOf,
  kindOf,
  parseZoom,
  pathOf,
  paths,
  primitiveOf,
  scopeOf,
  sequenceOf,
  trailOf,
  UNSCOPED,
  type Level,
  type SkillDetailView,
  type SkillsView,
  type Zoom,
} from "../../core/index.ts"
import { useShell } from "../context.tsx"
import { FramingLevel } from "./framing.tsx"
import { Ladder, type Step } from "./ladder.tsx"
import { CameFromContext, ProjectPlaces, Run } from "./parts.tsx"
import { PrimitiveLevel } from "./primitive.tsx"
import { RethinkLevel } from "./rethink.tsx"
import { SkillLevel } from "./skill.tsx"
import { SourceLevel } from "./source.tsx"
import { WorkspaceLevel } from "./workspace.tsx"

const ROOT_STEP: Step = { level: 1, route: "/skills", label: "baba" }
const NOWHERE: ReadonlySet<string> = new Set()
const KIND_TITLE = { attend: "Attend cue", mute: "Mute cue", leap: "Leap", taste: "Taste axis" } as const

function isTyping(el: Element | null): boolean {
  return el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")
}

function usePrevious(route: string): string | undefined {
  const [seen, setSeen] = useState<{ route: string; previous?: string }>({ route })

  if (seen.route !== route) {
    setSeen({ route, previous: seen.route })
  }

  return seen.route === route ? seen.previous : seen.route
}

function stripWorkspacePrefix(pathname: string): string {
  const match = /^\/w\/[^/]+(\/.*)?$/.exec(pathname)

  if (!match) {
    return pathname
  }

  return match[1] || "/skills"
}

export function SkillsMicroscope() {
  const { route, navigate, api, openSkillPage, activeProject, bootstrap } = useShell()
  const [workspace, setWorkspace] = useState<SkillsView | null>(null)
  const [detailCache, setDetailCache] = useState<Record<string, SkillDetailView>>({})
  const [loading, setLoading] = useState(true)
  const [dim, setDim] = usePref<boolean>("babavoss.skills.dimMechanics", true)
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null)
  const isProjectScoped = /^\/w\/[^/]+/.test(route)
  const subRoute = useMemo(() => stripWorkspacePrefix(route), [route])
  const previous = usePrevious(subRoute)
  const zoom = useMemo<Zoom>(() => parseZoom(subRoute) ?? { kind: "workspace", level: 1 }, [subRoute])
  const slug = zoom.kind === "workspace" ? undefined : zoom.slug
  const projectSlug = isProjectScoped ? activeProject?.slug : undefined
  const scope = isProjectScoped ? "project" : "home"
  const projectQuery = projectSlug
    ? `?project=${encodeURIComponent(projectSlug)}&scope=project`
    : `?scope=${scope}`
  const cacheKey = slug ? `${scope}:${projectSlug ?? "home"}:${slug}` : undefined
  const skill = cacheKey ? detailCache[cacheKey] : undefined
  const detailRef = useRef(detailCache)
  detailRef.current = detailCache

  const refreshWorkspace = async () => {
    setLoading(true)
    try {
      const ws = await api<SkillsView & { error?: unknown }>(`/__api/promptware${projectQuery}`)

      if (ws && typeof ws === "object" && !("error" in ws) && Array.isArray(ws.skills)) {
        setWorkspace(ws)
      }
    } catch {
      // Ignore transient load errors (e.g. during host restart)
    } finally {
      setLoading(false)
    }
  }

  const refreshSkill = async (targetSlug: string) => {
    try {
      const det = await api<SkillDetailView>(`/__api/promptware/${encodeURIComponent(targetSlug)}${projectQuery}`)
      if (det && "slug" in det) {
        const key = `${scope}:${projectSlug ?? "home"}:${targetSlug}`
        setDetailCache((prev) => ({ ...prev, [key]: det }))
      }
    } catch {
      // Ignore missing skill
    }
  }

  useEffect(() => {
    void refreshWorkspace()
  }, [projectQuery])

  useEffect(() => {
    if (slug && cacheKey && !detailRef.current[cacheKey]) {
      void refreshSkill(slug)
    }
  }, [slug, cacheKey, projectQuery])

  // Build magnification trail and reachable 5-slot targets
  const trail = useMemo(() => trailOf(zoom, skill), [zoom, skill])
  const steps: Step[] = useMemo(() => {
    return trail.map((z) => {
      if (z.kind === "workspace") {
        return ROOT_STEP
      }
      if (z.kind === "skill") {
        return { level: 2, route: pathOf(z), label: skill?.title ?? z.slug }
      }
      if (z.kind === "framing") {
        const f = skill?.framings.find((x) => x.id === z.framing)

        return { level: 3, route: pathOf(z), label: f?.name ?? (z.framing === UNSCOPED ? "Unscoped" : z.framing) }
      }
      if (z.kind === "rethink") {
        return { level: 3, route: pathOf(z), label: "Rethink" }
      }
      if (z.kind === "primitive") {
        const p = skill && primitiveOf(skill, z.section, z.id)

        return { level: 4, route: pathOf(z), label: p ? KIND_TITLE[kindOf(p)] : z.id }
      }

      return { level: 5, route: pathOf(z), label: z.line ? `${z.doc}:${z.line}` : z.doc }
    })
  }, [trail, skill])

  const targets: (Step | undefined)[] = useMemo(() => {
    const slots: (Step | undefined)[] = [undefined, undefined, undefined, undefined, undefined]

    for (const s of steps) {
      slots[s.level - 1] = s
    }
    if (skill) {
      if (!slots[2] && skill.framings[0]) {
        const f = skill.framings[0]
        slots[2] = { level: 3, route: paths.framing(skill.slug, f.id), label: f.name }
      }
      if (!slots[3] && skill.framings[0]) {
        const sc = scopeOf(skill, skill.framings[0].id)
        const firstP = sc && sequenceOf(sc)[0]

        if (firstP) {
          slots[3] = { level: 4, route: paths.primitive(skill.slug, firstP.section, firstP.item.id), label: headlineOf(firstP) }
        }
      }
      if (!slots[4] && skill.files[0]) {
        slots[4] = { level: 5, route: paths.source(skill.slug, skill.files[0].file), label: skill.files[0].file }
      }
    }

    return slots
  }, [steps, skill])

  const cameFrom = useMemo<ReadonlySet<string>>(() => {
    if (!previous) {
      return NOWHERE
    }
    const prevZoom = parseZoom(previous)

    if (!prevZoom || prevZoom.level <= zoom.level) {
      return NOWHERE
    }

    return new Set([previous, ...trailOf(prevZoom, skill).map(pathOf)])
  }, [previous, zoom.level, skill])

  // Sibling navigation for Primitive level
  const primitiveCtx = useMemo(() => {
    if (zoom.kind !== "primitive" || !skill) {
      return null
    }
    const p = primitiveOf(skill, zoom.section, zoom.id)

    if (!p) {
      return null
    }
    const sc = scopeOf(skill, framingKey(skill, p.item.framing))
    const seq = sc ? sequenceOf(sc) : [p]
    const idx = seq.findIndex((x) => x.section === p.section && x.item.id === p.item.id)
    const prevP = idx > 0 ? seq[idx - 1] : undefined
    const nextP = idx >= 0 && idx < seq.length - 1 ? seq[idx + 1] : undefined

    return {
      primitive: p,
      position: { n: Math.max(1, idx + 1), of: seq.length },
      previous: prevP ? paths.primitive(skill.slug, prevP.section, prevP.item.id) : undefined,
      next: nextP ? paths.primitive(skill.slug, nextP.section, nextP.item.id) : undefined,
    }
  }, [zoom, skill])

  // Keyboard zoom grammar: Escape / ArrowLeft zooms out, ArrowRight zooms in, ArrowUp / ArrowDown moves siblings or rows
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(document.activeElement)) {
        return
      }
      const parentStep = steps.length > 1 ? steps[steps.length - 2] : undefined

      if (event.key === "Escape" || event.key === "ArrowLeft") {
        if (parentStep) {
          event.preventDefault()
          navigate(parentStep.route)
        }

        return
      }
      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        if (primitiveCtx) {
          const target = event.key === "ArrowUp" ? primitiveCtx.previous : primitiveCtx.next

          if (target) {
            event.preventDefault()
            navigate(target)
          }

          return
        }
        const rows = [...(stageEl?.querySelectorAll<HTMLElement>("[data-zoom-row]") ?? [])]

        if (rows.length > 0) {
          event.preventDefault()
          const cur = rows.indexOf(document.activeElement as HTMLElement)
          const delta = event.key === "ArrowDown" ? 1 : -1
          const nextIdx = cur < 0 ? (delta > 0 ? 0 : rows.length - 1) : (cur + delta + rows.length) % rows.length
          rows[nextIdx]?.focus()
        }

        return
      }
      if (event.key === "ArrowRight") {
        const focusedRoute = (document.activeElement as HTMLElement | null)?.dataset?.route

        if (focusedRoute) {
          event.preventDefault()
          navigate(focusedRoute)

          return
        }
        const deeper = targets[zoom.level]

        if (deeper) {
          event.preventDefault()
          navigate(deeper.route)
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [steps, targets, zoom.level, primitiveCtx, stageEl, navigate])

  const projectLabel = isProjectScoped ? (activeProject?.name ?? workspace?.project ?? bootstrap.projectName) : "User"

  const headerNav: ReactNode =
    zoom.kind === "workspace" ? (
      isProjectScoped && activeProject ? (
        <ProjectPlaces projectSlug={activeProject.slug} projectName={projectLabel} />
      ) : (
        <>
          <Header.Crumb label="babavoss" onClick={() => navigate("/")} />
          <Header.Title meta={projectLabel}>{isProjectScoped ? "baba" : "User skills"}</Header.Title>
        </>
      )
    ) : (
    <>
      <Header.Crumb label="babavoss" onClick={() => navigate("/")} />
      {steps.slice(0, -1).map((step) => (
        <Header.Crumb
          key={step.route}
          label={step.level === 1 && !isProjectScoped ? "User skills" : step.label}
          onClick={() => navigate(step.route)}
        />
      ))}
      <Header.Title>
        <Run text={steps[steps.length - 1]?.label ?? "baba"} />
      </Header.Title>
    </>
  )

  const doc = zoom.kind === "source" && skill ? docOf(skill.files, zoom.doc) ?? skill.files[0] : undefined

  const headerTools: ReactNode = (
    <div className="flex items-center gap-1.5">
      {zoom.kind === "source" && skill && skill.files.length > 1 && (
        <div className="hidden items-center gap-1 md:flex">
          {skill.files.map((f) => {
            const active = doc?.file === f.file

            return (
              <Button
                key={f.file}
                size="xs"
                variant={active ? "secondary" : "ghost"}
                onClick={() => navigate(paths.source(skill.slug, f.file))}
              >
                {f.file.replace(/^references\//, "")}
              </Button>
            )
          })}
        </div>
      )}
      {zoom.kind === "source" && (
        <Button size="xs" variant={dim ? "secondary" : "ghost"} onClick={() => setDim(!dim)}>
          Dim mechanics
        </Button>
      )}
      {skill?.hasBaba && (
        <>
          <Button size="xs" variant="default" onClick={() => void openSkillPage(skill.slug)}>
            <PlayIcon className="size-3" />
            Open page
          </Button>
          <Button size="icon-xs" variant="ghost" tip="Open headless" onClick={() => void openSkillPage(skill.slug, { headless: true })}>
            <TerminalIcon className="size-3.5" />
          </Button>
        </>
      )}
      <Ladder targets={targets} level={zoom.level as Level} />
      <Button
        size="icon-xs"
        variant="ghost"
        tip="Rescan skills"
        onClick={() => {
          void refreshWorkspace()
          if (slug) {
            void refreshSkill(slug)
          }
        }}
      >
        <RefreshCwIcon className="size-3.5" />
      </Button>
    </div>
  )

  let body: ReactNode

  if (zoom.kind === "workspace") {
    body = workspace ? (
      <WorkspaceLevel root={workspace} />
    ) : (
      <Content.Prose>
        <p className="text-body text-muted-foreground">{loading ? "Scanning skills…" : "No skills found."}</p>
      </Content.Prose>
    )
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
    body = primitiveCtx ? (
      <PrimitiveLevel
        skill={skill}
        primitive={primitiveCtx.primitive}
        position={primitiveCtx.position}
        previous={primitiveCtx.previous}
        next={primitiveCtx.next}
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
      <Frame.Sheet headerLabel="baba" headerNav={headerNav} headerTools={headerTools}>
        <div ref={setStageEl} className={cn("flex min-h-0 flex-1 flex-col overflow-hidden")}>
          {body}
        </div>
      </Frame.Sheet>
    </CameFromContext.Provider>
  )
}
