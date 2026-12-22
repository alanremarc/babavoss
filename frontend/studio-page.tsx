// Shell page of one home: a top bar with breadcrumbs, the page's own tools, Settings, and Exit, then the page

import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivityIcon, LogOutIcon, SettingsIcon } from "lucide-react"
import { cn, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { BranchName } from "./icons.tsx"
import { RING } from "./skills/parts.tsx"
import { parseZoom } from "./skills/salience/index.ts"
import { placeParts } from "./homes.ts"

export type PageScope =
  | { readonly kind: "home"; readonly view: "babas" | "audit" }
  | { readonly kind: "skill"; readonly skillSlug: string; readonly view: "promptware" | "audit" }

const PageBarContext = createContext<{ readonly nav: HTMLElement | null; readonly tools: HTMLElement | null }>({
  nav: null,
  tools: null,
})

/** Puts a page's deeper breadcrumbs and its tools into the top bar. */
export function PageBar({ nav, tools }: { readonly nav?: ReactNode; readonly tools?: ReactNode }) {
  const slots = useContext(PageBarContext)

  return (
    <>
      {nav && slots.nav ? createPortal(nav, slots.nav) : null}
      {tools && slots.tools ? createPortal(tools, slots.tools) : null}
    </>
  )
}

/** One step of the breadcrumbs. The step the page stands on has no `onClick`. */
export function Crumb({
  label,
  first = false,
  onClick,
}: {
  readonly label: ReactNode
  readonly first?: boolean
  readonly onClick?: () => void
}) {
  return (
    <>
      {!first && (
        <span aria-hidden className="shrink-0 text-meta text-subtle-foreground/50 select-none max-sm:hidden">
          /
        </span>
      )}
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className={cn(
            "h-6 max-w-80 min-w-8 cursor-pointer truncate rounded-md px-1.5 text-body text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground max-sm:hidden",
            RING,
          )}
        >
          {label}
        </button>
      ) : (
        <span aria-current="page" className="min-w-0 truncate px-1.5 text-body font-medium text-foreground">
          {label}
        </span>
      )}
    </>
  )
}

function IconButton({
  label,
  slot,
  current = false,
  onClick,
  children,
}: {
  readonly label: string
  readonly slot: string
  readonly current?: boolean
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-current={current ? "page" : undefined}
          data-action={slot}
          onClick={onClick}
          className={cn(
            "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md transition-colors [&_svg]:size-3.5",
            current
              ? "bg-foreground/[0.08] text-foreground"
              : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            RING,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}

const BAR_LINK = cn(
  "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
  RING,
)

/** Leads back to the home picker. A modified click opens the picker in another browser tab, and this one stays. */
function ExitButton({
  exiting,
  callsElsewhere,
  onExit,
}: {
  readonly exiting: boolean
  readonly callsElsewhere: number
  readonly onExit: () => void
}) {
  const waiting =
    callsElsewhere > 0 ? `${callsElsewhere} ${callsElsewhere === 1 ? "call waits" : "calls wait"} in another home` : ""

  return (
    <a
      href="/"
      data-slot="exit"
      aria-disabled={exiting || undefined}
      title={waiting ? `Exit to homes · ${waiting}` : "Exit to homes"}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
          return
        }
        e.preventDefault()
        onExit()
      }}
      className={cn(
        BAR_LINK,
        exiting && "baba-shimmer pointer-events-none",
      )}
    >
      {waiting ? (
        <span
          aria-hidden
          data-slot="calls-elsewhere"
          className="size-1.5 shrink-0 animate-pulse rounded-full bg-destructive"
        />
      ) : (
        <LogOutIcon className="size-3.5" aria-hidden />
      )}
      <span className="max-sm:sr-only">Exit</span>
    </a>
  )
}

export function StudioPage({
  scope,
  exiting,
  callsElsewhere,
  onExit,
  children,
}: {
  readonly scope: PageScope
  readonly exiting: boolean
  /** Host calls waiting for the person in other homes. */
  readonly callsElsewhere: number
  readonly onExit: () => void
  readonly children: ReactNode
}) {
  const { home, skillEntries, route, navigate } = useStudio()
  const [nav, setNav] = useState<HTMLElement | null>(null)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const place = placeParts(home)
  const atHome = scope.kind === "home" && scope.view === "babas"
  const skillSlug = scope.kind === "skill" ? scope.skillSlug : undefined
  const skill = skillEntries.find((e) => e.skill === skillSlug)
  const skillBase = skillSlug ? `/skills/${encodeURIComponent(skillSlug)}` : ""
  // Deeper levels of the Promptware add their own steps.
  const atSkill = scope.view === "promptware" && (parseZoom(route)?.level ?? 2) <= 2

  return (
    <PageBarContext.Provider value={{ nav, tools }}>
      <header
        data-slot="page-bar"
        className="flex h-bar shrink-0 items-center gap-1 border-b border-border-subtle bg-background px-2.5"
      >
        <nav aria-label="Breadcrumbs" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          <Crumb
            first
            label={
              <>
                {place.name}
                {place.branch && <BranchName branch={place.branch} className="ml-2" />}
              </>
            }
            onClick={atHome ? undefined : () => navigate("/")}
          />
          {skillSlug && (
            <Crumb label={skill?.title ?? skillSlug} onClick={atSkill ? undefined : () => navigate(skill?.promptware?.at ?? skillBase)} />
          )}
          {scope.view === "audit" && <Crumb label="Audit" />}
          <div ref={setNav} className="contents" />
        </nav>

        <div ref={setTools} className="flex shrink-0 items-center gap-1.5 empty:hidden" />
        {skillSlug && skill?.hasBlueprint && (
          <IconButton
            label={`${skill.title} audit`}
            slot="skill-audit"
            current={scope.view === "audit"}
            onClick={() => navigate(`${skillBase}/audit`)}
          >
            <ActivityIcon aria-hidden />
          </IconButton>
        )}
        {atHome && (
          <button type="button" data-action="audit" onClick={() => navigate("/audit")} className={BAR_LINK}>
            Audit
          </button>
        )}
        <IconButton
          label={skillSlug ? `${skill?.title ?? skillSlug} settings` : "Settings"}
          slot="settings"
          onClick={() => navigate(`${skillBase}/settings`)}
        >
          <SettingsIcon aria-hidden />
        </IconButton>
        <ExitButton exiting={exiting} callsElsewhere={callsElsewhere} onExit={onExit} />
      </header>

      <div data-slot="studio-page" data-view={scope.view} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </PageBarContext.Provider>
  )
}
