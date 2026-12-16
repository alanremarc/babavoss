// The root skill's page, the shell's own places: Skills at /skills and Settings at /settings (settings.tsx), one
// switch apart in the header, and below Skills a microscope over skill promptware.
// One Frame.Sheet whose route is the magnification — workspace, skill, framing, primitive, source — and each
// level draws one grain and nothing finer, so the least possible shows until it is asked for. The header says where the
// lens stands (the crumbs back out, the ladder's five bars); a row or → zooms in, Escape or ← zooms out, ↑ ↓ move among
// siblings; Header.Copy copies the address of the exact lens.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { RefreshCwIcon, TelescopeIcon } from "lucide-react"
import {
  Button,
  Content,
  DropdownMenuItem,
  DropdownMenuShortcut,
  Frame,
  Header,
  cn,
  useInspector,
  usePref,
  type InspectorStatus,
} from "babavoss/ui"
import { useConventions, useHandle, useLive, useTab } from "babavoss/ui"
import type { SkillsView, SkillDetailView } from "../src/baba.ts"
import {
  docOf,
  flaggedOf,
  framingKey,
  headlineOf,
  kindOf,
  LEVEL_NAMES,
  parseZoom,
  pathOf,
  paths,
  primitiveOf,
  scopeOf,
  sequenceOf,
  trailOf,
  type Level,
  type Zoom,
  UNSCOPED,
} from "../src/zoom.ts"
import { FramingLevel } from "./framing.tsx"
import { Ladder, type Step } from "./ladder.tsx"
import { CameFromContext, Places, Run } from "./parts.tsx"
import { skillsPref } from "./prefs.ts"
import { PrimitiveLevel } from "./primitive.tsx"
import { RethinkLevel } from "./rethink.tsx"
import { SettingsPage } from "./settings.tsx"
import { SkillLevel } from "./skill.tsx"
import { SourceLevel } from "./source.tsx"
import { WincePopover } from "./wince.tsx"
import { WorkspaceLevel } from "./workspace.tsx"

type SkillZoomed = Exclude<Zoom, { kind: "workspace" }>
type Facts = Record<string, string | number>

const ROOT_STEP: Step = { level: 1, route: "/skills", label: "Skills" }
const NOWHERE: ReadonlySet<string> = new Set()
const KIND_TITLE = { attend: "Attend cue", mute: "Mute cue", leap: "Leap", taste: "Taste axis" } as const

/** How a level arrives: grown toward the reader when zooming in, settled back when zooming out, eased in beside a sibling. */
const ARRIVES = {
  none: "",
  in: "animate-in fade-in-0 zoom-in-[0.985] duration-200 ease-out",
  out: "animate-in fade-in-0 zoom-in-[1.015] duration-200 ease-out",
  beside: "animate-in fade-in-50 duration-150 ease-out",
} as const

const uriOf = (address: string, route: string): string => (address === "/" ? route : route === "/" ? address : `${address}${route}`)

/** The route the page stood at before this one, for the direction a level arrives from and the row to land on. */
function usePrevious(route: string): string | undefined {
  const [seen, setSeen] = useState<{ route: string; previous?: string }>({ route })

  if (seen.route !== route) setSeen({ route, previous: seen.route })

  return seen.route === route ? seen.previous : seen.route
}

const typing = (element: Element | null): boolean =>
  element instanceof HTMLElement && (element.isContentEditable || element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.tagName === "SELECT")

/**
 * The stage every level stands on: the sheet, its header (crumbs out, the title, the ladder, the tools, the lens's address),
 * the keys that move the lens, the row a zoom-out lands on, and the page's one Edit Mode port.
 */
function Stage({
  level,
  steps,
  targets,
  title,
  tools,
  siblings,
  into,
  previous,
  cameFrom,
  status,
  facts,
  children,
}: {
  level: Level
  /** The lenses from the workspace down to this one, which is the last. */
  steps: Step[]
  /** Reachable lens targets across all 5 magnification slots (1..5) for bidirectional ladder scrubbing. */
  targets?: readonly (Step | undefined)[]
  title: ReactNode
  tools?: ReactNode
  /** The lenses beside this one at the same magnification, where ↑ and ↓ lead. */
  siblings?: { previous?: string; next?: string }
  /** Where → leads when no row holds the focus. */
  into?: string
  previous?: string
  cameFrom: ReadonlySet<string>
  status?: InspectorStatus
  facts?: Facts
  children: ReactNode
}) {
  const { address, route, navigate, call } = useTab()
  const { motion } = useConventions()
  const [dim, setDim] = usePref<boolean>(skillsPref("dimMechanics"), true)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const crumbs = steps.slice(0, -1)
  const up = crumbs[crumbs.length - 1]?.route
  const before = previous === undefined ? undefined : (parseZoom(previous)?.level ?? 1)
  const arrives = before === undefined ? "none" : before < level ? "in" : before > level ? "out" : "beside"
  const reading = level === 5

  useEffect(() => {
    if (!stage || cameFrom.size === 0) return

    for (const row of stage.querySelectorAll<HTMLElement>("[data-zoom-row]")) {
      if (!cameFrom.has(row.dataset.route ?? "")) continue
      row.focus()

      return
    }
    // Only as a level lands: what it came from is read then, once.
  }, [stage])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if (typing(document.activeElement) || document.querySelector('[role="dialog"], [role="menu"]')) return

      const rows = [...(stage?.querySelectorAll<HTMLElement>("[data-zoom-row]") ?? [])]
      const index = rows.indexOf(document.activeElement as HTMLElement)
      const go = (to: string | undefined) => {
        if (!to) return
        event.preventDefault()
        navigate(to)
      }

      if (event.key === "Escape" || event.key === "ArrowLeft") return go(up)
      if (event.key === "ArrowRight") return go(index >= 0 ? rows[index]!.dataset.route : into)
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return

      const forward = event.key === "ArrowDown"

      if (siblings) return go(forward ? siblings.next : siblings.previous)
      if (reading || rows.length === 0) return
      event.preventDefault()
      rows[index < 0 ? (forward ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, index + (forward ? 1 : -1)))]!.focus()
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [stage, up, into, siblings?.previous, siblings?.next, reading, navigate])

  useInspector(
    {
      id: "microscope",
      name: "Microscope",
      slot: "frame/sheet",
      ...(status ? { status } : {}),
      summary: `Level ${level} of ${LEVEL_NAMES.length} · ${LEVEL_NAMES[level - 1]} · ${route}`,
      ...(facts ? { facts } : {}),
      controls: [
        { id: "dim-mechanics", kind: "toggle", label: "Recede mechanics in source", value: dim },
        { id: "zoom-out", kind: "action", label: "Zoom out one level", disabled: !up },
        { id: "rescan", kind: "action", label: "Rescan workspace" },
      ],
      element: stage,
    },
    (control, value) => {
      if (control === "dim-mechanics") setDim(Boolean(value))
      else if (control === "zoom-out" && up) navigate(up)
      else if (control === "rescan") void call("/skills", "scan", {})
    },
  )

  return (
    <Frame.Sheet
      headerLabel="Skills"
      headerNav={
        <>
          {crumbs.map((step, index) => (
            <span key={step.route} className={index < crumbs.length - 1 ? "hidden sm:contents" : "contents"}>
              <Header.Crumb label={<Run text={step.label} />} onClick={() => navigate(step.route)} />
            </span>
          ))}
          {title}
        </>
      }
      headerTools={
        <>
          <Ladder
            targets={
              targets ??
              LEVEL_NAMES.map((_, index) => {
                const n = (index + 1) as Level

                return steps.find((s) => s.level === n)
              })
            }
            level={level}
          />
          {tools}
          <Header.Copy uri={uriOf(address, route)} />
        </>
      }
    >
      <CameFromContext.Provider value={cameFrom}>
        <div key={route} ref={setStage} className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", motion !== "reduced" && ARRIVES[arrives])}>
          {children}
        </div>
      </CameFromContext.Provider>
    </Frame.Sheet>
  )
}

/** What a level shows when the thing it was zoomed into is no longer there: a skill is edited live, under the lens. */
const Gone = ({ what }: { what: string }) => (
  <Content.Empty icon={<TelescopeIcon />} title={`No ${what} here`}>
    It was edited away on disk, or the address names nothing. Press Esc to zoom out.
  </Content.Empty>
)

function WorkspaceZoom({ previous, remembered }: { previous?: string; remembered: readonly Zoom[] }) {
  const { view: root, error } = useLive<SkillsView>("/skills")
  const scan = useHandle("scan", { path: "/skills" })
  const cameFrom = useMemo(() => {
    const before = previous === undefined ? undefined : parseZoom(previous)

    return new Set(before && before.kind !== "workspace" ? [paths.skill(before.slug)] : [])
  }, [previous])
  const targets = useMemo<readonly (Step | undefined)[]>(() => {
    const rem2 = remembered.find((z): z is Extract<Zoom, { level: 2 }> => z.level === 2)
    const picked = (rem2 && root?.skills.find((s) => s.slug === rem2.slug)) ?? root?.skills.find((s) => s.mapped) ?? root?.skills[0]
    const step2: Step | undefined = picked ? { level: 2, route: picked.at, label: picked.title } : undefined

    return [ROOT_STEP, step2, undefined, undefined, undefined]
  }, [root, remembered])
  const hurting = root?.skills.filter((skill) => skill.status === "warn").length ?? 0

  return (
    <Stage
      level={1}
      steps={[ROOT_STEP]}
      targets={targets}
      title={<Places meta={root?.project || undefined} />}
      tools={
        scan && (
          <Button variant="ghost" size="icon-sm" tip="Rescan workspace skills" disabled={scan.pending} onClick={() => void scan.call()}>
            <RefreshCwIcon />
          </Button>
        )
      }
      previous={previous}
      cameFrom={cameFrom}
      status={hurting > 0 ? "warn" : "ok"}
      facts={{ Skills: root?.skills.length ?? 0, Mapped: root?.skills.filter((skill) => skill.mapped).length ?? 0, Hurting: hurting }}
    >
      {root ? <WorkspaceLevel root={root} /> : error ? <Content.Error title="Skills could not load" message={error} /> : null}
    </Stage>
  )
}

/** The file a source lens reads, as the header's title: with more than one file, the menu that turns to another. */
function FileTitle({ skill, file, line }: { skill: SkillDetailView; file: string; line?: number }) {
  const { navigate } = useTab()
  const at = line === undefined ? "" : `:${line}`

  if (skill.files.length < 2) {
    return (
      <Header.Title meta={at || undefined}>
        <span className="font-mono">{file}</span>
      </Header.Title>
    )
  }

  return (
    <Header.Menu
      label={
        <span className="font-mono text-foreground tabular-nums">
          {file}
          {at}
        </span>
      }
    >
      {skill.files.map((doc) => (
        <DropdownMenuItem key={doc.file} onSelect={() => navigate(paths.source(skill.slug, doc.file))}>
          <span className="font-mono">{doc.file}</span>
          <DropdownMenuShortcut>{doc.lines}L</DropdownMenuShortcut>
        </DropdownMenuItem>
      ))}
    </Header.Menu>
  )
}

const labelOf = (zoom: Zoom, skill: SkillDetailView): string => {
  if (zoom.kind === "workspace") return ROOT_STEP.label
  if (zoom.kind === "skill") return skill.title
  if (zoom.kind === "framing") return scopeOf(skill, zoom.framing)?.framing?.name ?? "Unscoped"
  if (zoom.kind === "rethink") return "Rethink"
  if (zoom.kind === "source") return docOf(skill.files, zoom.doc)?.file ?? zoom.doc

  const found = primitiveOf(skill, zoom.section, zoom.id)

  return found ? KIND_TITLE[kindOf(found)] : "Primitive"
}

/** Computes all 5 bidirectional ladder slots (Workspace .. Source) from current steps, remembered deeper trail, and skill defaults. */
function buildSkillTargets(skill: SkillDetailView, steps: readonly Step[], remembered: readonly Zoom[]): readonly (Step | undefined)[] {
  const atLevel = (n: Level) => steps.find((s) => s.level === n)
  const step1 = atLevel(1) ?? ROOT_STEP
  const step2 = atLevel(2) ?? { level: 2, route: paths.skill(skill.slug), label: skill.title }

  let step3 = atLevel(3)

  if (!step3) {
    const rem3 = remembered.find((z) => z.level === 3 && "slug" in z && z.slug === skill.slug)

    if (rem3?.kind === "rethink") {
      step3 = { level: 3, route: pathOf(rem3), label: "Rethink" }
    } else if (rem3?.kind === "framing" && scopeOf(skill, rem3.framing)) {
      step3 = { level: 3, route: pathOf(rem3), label: labelOf(rem3, skill) }
    } else {
      const defFraming = skill.framings.find((f) => f.gate === "always") ?? skill.framings[0]

      if (defFraming) {
        step3 = { level: 3, route: paths.framing(skill.slug, defFraming.id), label: defFraming.name }
      } else if (scopeOf(skill, UNSCOPED)) {
        step3 = { level: 3, route: paths.framing(skill.slug, UNSCOPED), label: "Unscoped" }
      }
    }
  }

  let step4 = atLevel(4)
  const zoom3 = step3 ? parseZoom(step3.route) : undefined

  if (!step4 && zoom3?.kind === "framing") {
    const rem4 = remembered.find((z): z is Extract<Zoom, { kind: "primitive" }> => z.kind === "primitive" && z.slug === skill.slug)
    const remPrim = rem4 && primitiveOf(skill, rem4.section, rem4.id)

    if (rem4 && remPrim && framingKey(skill, remPrim.item.framing) === zoom3.framing) {
      step4 = { level: 4, route: pathOf(rem4), label: labelOf(rem4, skill) }
    } else {
      const scope = scopeOf(skill, zoom3.framing)
      const first = scope ? sequenceOf(scope)[0] : undefined

      if (first) {
        step4 = { level: 4, route: paths.primitive(skill.slug, first.section, first.item.id), label: KIND_TITLE[kindOf(first)] }
      }
    }
  }

  let step5 = atLevel(5)

  if (!step5) {
    const rem5 = remembered.find((z): z is Extract<Zoom, { kind: "source" }> => z.kind === "source" && z.slug === skill.slug)
    const remDoc = rem5 && docOf(skill.files, rem5.doc)
    const zoom4 = step4 ? parseZoom(step4.route) : undefined
    const prim4 = zoom4?.kind === "primitive" ? primitiveOf(skill, zoom4.section, zoom4.id) : undefined
    const primSrc = prim4?.item.source && skill.files.some((d) => d.file === prim4.item.source?.file) ? prim4.item.source : undefined
    const frame3 = zoom3?.kind === "framing" ? scopeOf(skill, zoom3.framing)?.framing : undefined
    const frameSrc = frame3?.source && skill.files.some((d) => d.file === frame3.source?.file) ? frame3.source : undefined

    if (rem5 && remDoc && (!zoom4 || remembered.some((z) => pathOf(z) === step4?.route))) {
      step5 = { level: 5, route: pathOf(rem5), label: rem5.line ? `${remDoc.file}:${rem5.line}` : remDoc.file }
    } else if (primSrc) {
      step5 = { level: 5, route: paths.source(skill.slug, primSrc.file, primSrc.line), label: primSrc.line ? `${primSrc.file}:${primSrc.line}` : primSrc.file }
    } else if (frameSrc) {
      step5 = {
        level: 5,
        route: paths.source(skill.slug, frameSrc.file, frameSrc.line),
        label: frameSrc.line ? `${frameSrc.file}:${frameSrc.line}` : frameSrc.file,
      }
    } else if (skill.files[0]) {
      step5 = { level: 5, route: paths.source(skill.slug, skill.files[0].file), label: skill.files[0].file }
    }
  }

  return [step1, step2, step3, step4, step5]
}

/** Levels 2 to 5: every lens inside one skill is read from the skill's one live view, so zooming never waits on a read. */
function SkillZoom({
  zoom,
  previous,
  remembered,
  onTrail,
}: {
  zoom: SkillZoomed
  previous?: string
  remembered: readonly Zoom[]
  onTrail: (trail: Zoom[]) => void
}) {
  const [dim] = usePref<boolean>(skillsPref("dimMechanics"), true)
  const { view, error } = useLive<SkillDetailView>(paths.skill(zoom.slug))
  const skill = view?.slug === zoom.slug && !error ? view : undefined
  const cameFrom = useMemo(() => {
    const before = previous === undefined ? undefined : parseZoom(previous)

    return new Set(skill && before && before.level > zoom.level ? trailOf(before, skill).map(pathOf) : [])
    // Only as the route moves: live edits to the skill do not move where the lens came from.
  }, [previous, zoom.level, skill?.slug])

  const trail = useMemo(() => (skill ? trailOf(zoom, skill) : []), [zoom, skill])

  useEffect(() => {
    if (trail.length > 0) onTrail(trail)
  }, [trail, onTrail])

  if (!skill) {
    return (
      <Stage
        level={2}
        steps={[ROOT_STEP, { level: 2, route: paths.skill(zoom.slug), label: zoom.slug }]}
        title={<Header.Title>{zoom.slug}</Header.Title>}
        previous={previous}
        cameFrom={cameFrom}
      >
        {error ? <Gone what="skill" /> : null}
      </Stage>
    )
  }

  const steps: Step[] = trail.map((step) => ({ level: step.level, route: pathOf(step), label: labelOf(step, skill) }))
  const targets = buildSkillTargets(skill, steps, remembered)
  const warnings = skill.diagnostics.filter((d) => d.severity === "warn").length
  const hurting = warnings + skill.winces.filter((w) => !w.resolvedBy).length + flaggedOf(skill).length
  const facts: Facts = {
    Always: `${skill.budget.rootLines}L`,
    Gated: `${skill.budget.gatedLines}L`,
    Contrast: `${skill.budget.contrast}%`,
    Density: `${skill.budget.salienceShare}%`,
    "To rethink": hurting,
  }

  let title: ReactNode = <Header.Title status={skill.status === "warn" ? "warn" : undefined}>{skill.title}</Header.Title>
  let body: ReactNode = <SkillLevel skill={skill} />
  let context = ""
  let siblings: { previous?: string; next?: string } | undefined
  let into: string | undefined

  if (zoom.kind === "framing") {
    const scope = scopeOf(skill, zoom.framing)

    context = scope?.framing?.name ?? ""
    title = (
      <Header.Title>
        <Run text={labelOf(zoom, skill)} />
      </Header.Title>
    )
    body = scope ? <FramingLevel skill={skill} scope={scope} /> : <Gone what="framing" />
  } else if (zoom.kind === "rethink") {
    title = <Header.Title>Rethink</Header.Title>
    body = <RethinkLevel skill={skill} />
  } else if (zoom.kind === "primitive") {
    const found = primitiveOf(skill, zoom.section, zoom.id)
    const scope = found && scopeOf(skill, framingKey(skill, found.item.framing))
    const sequence = scope ? sequenceOf(scope) : []
    const index = found ? sequence.findIndex((p) => p.section === found.section && p.item.id === found.item.id) : -1
    const beside = (offset: number) => {
      const p = index < 0 ? undefined : sequence[index + offset]

      return p && paths.primitive(skill.slug, p.section, p.item.id)
    }
    const source = found?.item.source

    if (found) {
      context = `${kindOf(found)}: ${headlineOf(found)}`
      siblings = { previous: beside(-1), next: beside(1) }
      into = source && skill.files.some((doc) => doc.file === source.file) ? paths.source(skill.slug, source.file, source.line) : undefined
    }
    title = <Header.Title>{labelOf(zoom, skill)}</Header.Title>
    body = found ? (
      <PrimitiveLevel skill={skill} primitive={found} position={{ n: index + 1, of: sequence.length }} previous={siblings?.previous} next={siblings?.next} />
    ) : (
      <Gone what="primitive" />
    )
  } else if (zoom.kind === "source") {
    const doc = docOf(skill.files, zoom.doc)
    const line = doc && zoom.line !== undefined && zoom.line <= doc.lines ? zoom.line : undefined

    context = doc ? `${doc.file}${line === undefined ? "" : `:${line}`}` : ""
    title = doc ? <FileTitle skill={skill} file={doc.file} line={line} /> : <Header.Title>{zoom.doc}</Header.Title>
    body = doc ? <SourceLevel skill={skill} doc={doc} line={line} dim={dim} /> : <Gone what="file" />
  }

  return (
    <Stage
      level={zoom.level}
      steps={steps}
      targets={targets}
      title={title}
      tools={<WincePopover slug={skill.slug} context={context} />}
      siblings={siblings}
      into={into}
      previous={previous}
      cameFrom={cameFrom}
      status={skill.status === "warn" ? "warn" : skill.status === "ok" ? "ok" : undefined}
      facts={facts}
    >
      {body}
    </Stage>
  )
}

export default function BabavossPage() {
  const { route } = useTab()
  const previous = usePrevious(route)
  const memoryRef = useRef<Zoom[]>([])
  const [, bumpMemory] = useState(0)
  const zoom = parseZoom(route)

  const recordTrail = useMemo(
    () => (trail: Zoom[]) => {
      const current = memoryRef.current
      const sameBranch = trail.every((z) => {
        const match = current.find((m) => m.level === z.level)

        return match && pathOf(match) === pathOf(z)
      })

      if (sameBranch && current.length >= trail.length) return
      memoryRef.current = trail
      bumpMemory((n) => n + 1)
    },
    [],
  )

  if (route === "/settings") return <SettingsPage />
  if (!zoom) {
    return (
      <Stage
        level={2}
        steps={[ROOT_STEP, { level: 2, route, label: "Nowhere" }]}
        title={<Header.Title>Nowhere</Header.Title>}
        previous={previous}
        cameFrom={NOWHERE}
      >
        <Gone what="lens" />
      </Stage>
    )
  }

  return zoom.kind === "workspace" ? (
    <WorkspaceZoom previous={previous} remembered={memoryRef.current} />
  ) : (
    <SkillZoom zoom={zoom} previous={previous} remembered={memoryRef.current} onTrail={recordTrail} />
  )
}
