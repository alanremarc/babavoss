// Shared Salience GFM microscope atoms, unified Place switcher, and Scope dropdown (User-level or any Project)

import { createContext, useContext, useState, type ReactNode } from "react"
import { CheckIcon, ChevronDownIcon, EyeIcon } from "lucide-react"
import {
  cn,
  Content,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Header,
} from "babavoss/ui"
import { paths, type GateKind, type SourceAnchor } from "./salience/index.ts"
import { useStudio } from "../context.tsx"
import { ProjectMonogram } from "../icons.tsx"

export const ROOT_PLACES = [
  { at: "/", title: "babavoss" },
  { at: "/permissions", title: "Permissions" },
  { at: "/audit", title: "Audit" },
  { at: "/settings", title: "Settings" },
] as const

export function ScopeSwitcher() {
  const { projects, activeProject, selectProject } = useStudio()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Switch scope"
          className={cn(
            "inline-flex h-6 max-w-48 cursor-pointer items-center gap-1.5 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
            RING,
          )}
        >
          {activeProject ? (
            <span className="grid size-4 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
              <ProjectMonogram
                name={activeProject.name}
                className="inline-flex items-center justify-center text-[8px] font-semibold tracking-tight leading-none uppercase select-none"
              />
            </span>
          ) : (
            <EyeIcon className="size-3 shrink-0 text-primary" aria-hidden />
          )}
          <span className="truncate font-medium text-foreground">
            {activeProject ? activeProject.name : "User-level"}
          </span>
          <ChevronDownIcon className="size-3 shrink-0 opacity-60" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuItem onSelect={() => selectProject(null)} className="gap-2">
          <EyeIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="flex-1">User-level (~)</span>
          {!activeProject && <CheckIcon className="size-3.5 text-primary" aria-hidden />}
        </DropdownMenuItem>
        {projects.length > 0 && <DropdownMenuSeparator />}
        {projects.map((proj) => {
          const selected = activeProject?.slug === proj.slug

          return (
            <DropdownMenuItem key={proj.slug} onSelect={() => selectProject(proj.slug)} className="gap-2">
              <span className="grid size-4 shrink-0 place-items-center rounded-full bg-foreground/[0.08] text-foreground">
                <ProjectMonogram
                  name={proj.name}
                  className="inline-flex items-center justify-center text-[8px] font-semibold tracking-tight leading-none uppercase select-none"
                />
              </span>
              <span className="min-w-0 flex-1 truncate">{proj.name}</span>
              {selected && <CheckIcon className="size-3.5 text-primary" aria-hidden />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Places({ meta, note }: { readonly meta?: ReactNode; readonly note?: ReactNode }) {
  const { route, navigate, activeProject, pendingPermissions } = useStudio()
  const scopedPending = pendingPermissions.filter((p) =>
    activeProject
      ? p.source !== "global" && (!p.projectDir || p.projectDir === activeProject.path)
      : p.source === "global",
  ).length

  const normalizedRoute = route.replace(/^\/w\/[^/]+/, "") || "/"
  const here =
    ROOT_PLACES.find((p) =>
      p.at === "/"
        ? normalizedRoute === "/" || normalizedRoute === "/skills"
        : normalizedRoute === p.at || normalizedRoute.startsWith(`${p.at}/`),
    ) ?? ROOT_PLACES[0]

  return (
    <>
      <ScopeSwitcher />
      <Header.Segments
        label="Babavoss"
        options={ROOT_PLACES.map((p) => ({
          id: p.at,
          label: p.at === "/permissions" && scopedPending > 0 ? `${p.title} (${scopedPending})` : p.title,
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
