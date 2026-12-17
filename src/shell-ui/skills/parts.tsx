// Shared Salience GFM microscope atoms and Root place switcher (Skills, Permissions, Audit, Settings)

import { createContext, useContext, useState, type ReactNode } from "react"
import { cn, Content, Header } from "babavoss/ui"
import { paths, type GateKind, type SourceAnchor } from "../../core/index.ts"
import { useShell } from "../context.tsx"

export const ROOT_PLACES = [
  { at: "/", title: "babavoss" },
  { at: "/permissions", title: "Permissions" },
  { at: "/audit", title: "Audit" },
  { at: "/settings", title: "Settings" },
] as const

export function Places({ meta, note }: { readonly meta?: ReactNode; readonly note?: ReactNode }) {
  const { route, navigate, pendingPermissions } = useShell()
  const userPending = pendingPermissions.filter((p) => p.source === "global").length
  const here =
    ROOT_PLACES.find((p) => (p.at === "/" ? route === "/" : route === p.at || route.startsWith(`${p.at}/`))) ??
    ROOT_PLACES[0]

  return (
    <>
      <Header.Segments
        label="Babavoss"
        options={ROOT_PLACES.map((p) => ({
          id: p.at,
          label: p.at === "/permissions" && userPending > 0 ? `${p.title} (${userPending})` : p.title,
        }))}
        value={here.at}
        set={(to) => to !== here.at && navigate(to)}
      />
      <Header.Title meta={meta} note={note}>
        <span className="sr-only">{here.title}</span>
      </Header.Title>
    </>
  )
}

export function ProjectPlaces({
  projectSlug,
  projectName,
  meta,
}: {
  readonly projectSlug: string
  readonly projectName: string
  readonly meta?: ReactNode
}) {
  const { route, navigate, pendingPermissions, projects } = useShell()
  const base = `/w/${encodeURIComponent(projectSlug)}`
  const projectPath = projects.find((p) => p.slug === projectSlug)?.path
  const projectPending = pendingPermissions.filter(
    (p) => p.source !== "global" && (!projectPath || !p.projectDir || p.projectDir === projectPath),
  ).length

  const places = [
    { at: `${base}/skills`, title: "baba" },
    { at: `${base}/permissions`, title: "Permissions" },
    { at: `${base}/audit`, title: "Audit" },
    { at: `${base}/settings`, title: "Settings" },
  ] as const

  const here =
    places.find((p) => route === p.at || route.startsWith(`${p.at}/`)) ?? places[0]

  return (
    <>
      <Header.Crumb label="babavoss" onClick={() => navigate("/")} />
      <Header.Segments
        label={projectName}
        options={places.map((p) => ({
          id: p.at,
          label: p.title === "Permissions" && projectPending > 0 ? `${p.title} (${projectPending})` : p.title,
        }))}
        value={here.at}
        set={(to) => to !== here.at && navigate(to)}
      />
      <Header.Title meta={meta ?? projectName}>
        <span className="sr-only">{here.title}</span>
      </Header.Title>
    </>
  )
}

export const CameFromContext = createContext<ReadonlySet<string>>(new Set())

export const Run = ({ text, className }: { readonly text: string; readonly className?: string }) => (
  <Content.Markdown inline text={text} className={className} />
)

export const Column = ({ className, children }: { readonly className?: string; readonly children: ReactNode }) => (
  <div className={cn("mx-auto flex w-full max-w-2xl flex-col gap-6", className)}>{children}</div>
)

export const Rows = ({ className, children }: { readonly className?: string; readonly children: ReactNode }) => (
  <div className={cn("-mx-2 flex flex-col", className)}>{children}</div>
)

export const STRUCK = "text-muted-foreground line-through decoration-destructive/60"

export function Kicker({ tone = "text-muted-foreground", className, children }: { readonly tone?: string; readonly className?: string; readonly children: ReactNode }) {
  return <span className={cn("text-badge font-semibold tracking-wider uppercase", tone, className)}>{children}</span>
}

export function Head({ title, count, tone, children }: { readonly title: ReactNode; readonly count?: number; readonly tone?: string; readonly children?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 pb-1">
      <Kicker tone={tone}>{title}</Kicker>
      {count !== undefined && <span className="font-mono text-badge text-muted-foreground/70 tabular-nums">{count}</span>}
      {children !== undefined && <span className="ml-auto flex items-center gap-1">{children}</span>}
    </div>
  )
}

export function Label({ tone = "text-muted-foreground/80", children }: { readonly tone?: string; readonly children: ReactNode }) {
  return <span className={cn("w-14 shrink-0 font-mono text-badge tracking-wide uppercase", tone)}>{children}</span>
}

export function Gate({ gate, colliding }: { readonly gate: GateKind; readonly colliding?: boolean }) {
  return <Label tone={gate === "always" ? (colliding ? "text-warning" : "text-foreground/80") : undefined}>{gate}</Label>
}

export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
const GROUND = "group relative flex rounded-md transition-colors hover:bg-foreground/[0.04] has-[[data-zoom-row]:focus-visible]:bg-foreground/[0.06]"

export function ZoomRow({
  to,
  leading,
  title,
  subtitle,
  meta,
  action,
  struck,
  hint,
  className,
}: {
  readonly to: string
  readonly leading?: ReactNode
  readonly title: ReactNode
  readonly subtitle?: ReactNode
  readonly meta?: ReactNode
  readonly action?: ReactNode
  readonly struck?: boolean
  readonly hint?: string
  readonly className?: string
}) {
  const { navigate } = useShell()
  const last = useContext(CameFromContext).has(to)

  return (
    <div className={cn(GROUND, last && "bg-foreground/[0.04]", className)}>
      <button
        type="button"
        data-zoom-row=""
        data-route={to}
        title={hint}
        onClick={() => navigate(to)}
        className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
      >
        {leading}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("truncate text-body", struck ? STRUCK : "text-foreground")}>{title}</span>
          {subtitle !== undefined && <span className="truncate text-meta text-muted-foreground">{subtitle}</span>}
        </span>
        {meta !== undefined && <span className="shrink-0 self-center font-mono text-meta text-muted-foreground tabular-nums">{meta}</span>}
        {action !== undefined && <span aria-hidden className="w-12 shrink-0" />}
      </button>
      {action !== undefined && <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">{action}</span>}
    </div>
  )
}

export function Anchor({ slug, source }: { readonly slug: string; readonly source: SourceAnchor }) {
  const { navigate } = useShell()
  const to = paths.source(slug, source.file, source.line)

  return (
    <button
      type="button"
      title="Zoom into the grounded line"
      onClick={() => navigate(to)}
      className={cn("cursor-pointer rounded-sm font-mono text-badge text-muted-foreground tabular-nums hover:text-foreground hover:underline", RING)}
    >
      {source.file.replace(/^references\//, "")}
      {source.line === undefined ? "" : `:${source.line}`}
    </button>
  )
}

export function Clamp({ text, lines = 2, className }: { readonly text: string; readonly lines?: 1 | 2; readonly className?: string }) {
  const [whole, setWhole] = useState(false)

  return (
    <button
      type="button"
      aria-expanded={whole}
      onClick={() => setWhole(!whole)}
      className={cn("block w-full cursor-pointer rounded-sm text-start", RING, !whole && (lines === 1 ? "line-clamp-1" : "line-clamp-2"), className)}
    >
      <Run text={text} />
    </button>
  )
}

export function firstSentence(text: string): string {
  const cut = /^(.+?[.!?])\s+(?=[A-Z`"“(])/.exec(text)

  return cut ? cut[1]! : text
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
