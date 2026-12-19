// Shared Salience GFM microscope atoms, unified Place switcher, and Scope dropdown (User-level or any Project)

import { useState, type ReactNode } from "react"
import { createContext, useContext } from "react"
import { cn, Content, Header } from "babavoss/ui"
import { paths, type GateKind, type SourceAnchor } from "./salience/index.ts"
import { useStudio } from "../context.tsx"

export interface BreadcrumbItem {
  readonly to: string
  readonly label: ReactNode
}

const ROUTE_TITLES: Readonly<Record<string, string>> = {
  "/skills": "Skills",
  "/audit": "Audit",
  "/settings": "Settings",
  "/permissions": "Permissions",
}

export function Places({
  title,
  crumbs,
  meta,
  note,
}: {
  readonly title?: ReactNode
  readonly crumbs?: readonly BreadcrumbItem[]
  readonly meta?: ReactNode
  readonly note?: ReactNode
}) {
  const { route, navigate } = useStudio()
  const normalizedRoute = route.replace(/^\/w\/[^/]+/, "") || "/"
  const resolvedTitle = title ?? ROUTE_TITLES[normalizedRoute] ?? ""

  return (
    <>
      {crumbs?.map((crumb) => (
        <Header.Crumb key={crumb.to} label={crumb.label} onClick={() => navigate(crumb.to)} />
      ))}
      <Header.Title meta={meta} note={note}>
        {resolvedTitle}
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
  return <span className={cn("text-meta font-semibold", tone, className)}>{children}</span>
}

export function Head({ title, count, tone, children }: { readonly title: ReactNode; readonly count?: number; readonly tone?: string; readonly children?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 pb-1.5">
      <Kicker tone={tone}>{title}</Kicker>
      {count !== undefined && <span className="text-meta text-subtle-foreground tabular-nums">{count}</span>}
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
const GROUND = "group relative flex rounded-md transition-colors hover:bg-accent/60 has-[[data-zoom-row]:focus-visible]:bg-accent"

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
  const { navigate } = useStudio()
  const last = useContext(CameFromContext).has(to)

  return (
    <div className={cn(GROUND, last && "bg-foreground/[0.04]", className)}>
      <button
        type="button"
        data-zoom-row=""
        data-route={to}
        title={hint}
        onClick={() => navigate(to)}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
      >
        {leading}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("truncate text-body", struck ? STRUCK : "text-foreground")}>{title}</span>
          {subtitle !== undefined && (
            <span className="flex min-w-0 items-center gap-2 text-meta text-muted-foreground">{subtitle}</span>
          )}
        </span>
        {meta !== undefined && <span className="shrink-0 self-center font-mono text-meta text-muted-foreground tabular-nums">{meta}</span>}
        {action !== undefined && <span aria-hidden className="w-12 shrink-0" />}
      </button>
      {action !== undefined && <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">{action}</span>}
    </div>
  )
}

export function Anchor({ slug, source }: { readonly slug: string; readonly source: SourceAnchor }) {
  const { navigate } = useStudio()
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
