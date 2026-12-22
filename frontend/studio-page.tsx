// Shell page of one workspace: one top bar with breadcrumbs, the page's own tools, Skills / Audit / Settings, and Exit, then the page

import { createContext, useContext, useState, type MouseEvent, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivityIcon, BookOpenIcon, CheckIcon, ChevronDownIcon, FileTextIcon, LogOutIcon, Settings2Icon, SlidersHorizontalIcon } from "lucide-react"
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Header,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "babavoss/ui"
import { useStudio } from "./context.tsx"
import type { SkillEntry } from "./skill-entry.ts"
import { RING } from "./skills/parts.tsx"
import { placeLabel } from "./workspaces.ts"

export type PageScope =
  | { readonly kind: "workspace"; readonly view: "skills" | "audit" | "settings" }
  | { readonly kind: "skill"; readonly skillSlug: string; readonly view: "promptware" | "audit" | "settings" }

const TITLES = { skills: "Skills", audit: "Audit", settings: "Settings", promptware: "Promptware" } as const

const PageBarContext = createContext<{ readonly nav: HTMLElement | null; readonly tools: HTMLElement | null }>({
  nav: null,
  tools: null,
})

/** Puts a page's deeper breadcrumbs and its tools into the top bar. */
export function PageBar({ nav, tools }: { readonly nav?: ReactNode; readonly tools?: ReactNode }) {
  const slots = useContext(PageBarContext)

  return (
    <>
      {nav && slots.nav
        ? createPortal(
            <>
              <Sep />
              {nav}
            </>,
            slots.nav,
          )
        : null}
      {tools && slots.tools ? createPortal(tools, slots.tools) : null}
    </>
  )
}

function CrumbMenu({ slot, label, children }: { readonly slot: string; readonly label: string; readonly children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-slot={slot}
          className={cn(
            "inline-flex h-6 min-w-0 max-w-44 cursor-pointer items-center gap-1 rounded-sm px-1 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
            RING,
          )}
        >
          <span className="truncate">{label}</span>
          <ChevronDownIcon className="size-3 shrink-0 opacity-50" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="max-h-72 min-w-44 overflow-y-auto">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function CrumbItem({
  icon,
  current,
  onSelect,
  children,
}: {
  readonly icon?: ReactNode
  readonly current: boolean
  readonly onSelect: () => void
  readonly children: ReactNode
}) {
  return (
    <DropdownMenuItem onSelect={onSelect} className="gap-2">
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {current && <CheckIcon className="size-3.5 shrink-0" aria-hidden />}
    </DropdownMenuItem>
  )
}

const Sep = () => (
  <span aria-hidden className="text-meta text-subtle-foreground/60 select-none">
    /
  </span>
)

function SkillCrumbs({ scope }: { readonly scope: Extract<PageScope, { kind: "skill" }> }) {
  const { skillEntries, navigate } = useStudio()
  const activeSkill = skillEntries.find((e) => e.skill === scope.skillSlug)
  const activeBase = `/skills/${encodeURIComponent(scope.skillSlug)}`

  // Another skill opens in the same view when it has one.
  const switchSkill = (entry: SkillEntry) => {
    const base = `/skills/${encodeURIComponent(entry.skill)}`
    const at = {
      promptware: entry.promptware?.at,
      audit: entry.hasBaba ? `${base}/audit` : undefined,
      settings: `${base}/settings`,
    }
    navigate(at[scope.view] ?? at.promptware ?? at.settings)
  }

  return (
    <>
      <span className="flex shrink-0 items-center max-sm:hidden">
        <Header.Crumb label="Skills" onClick={() => navigate("/")} />
      </span>
      <CrumbMenu slot="crumb-skill" label={activeSkill?.title ?? scope.skillSlug}>
        {skillEntries.map((entry) => (
          <CrumbItem key={entry.skill} current={entry.skill === scope.skillSlug} onSelect={() => switchSkill(entry)}>
            {entry.title}
          </CrumbItem>
        ))}
      </CrumbMenu>
      <Sep />
      <CrumbMenu slot="crumb-view" label={TITLES[scope.view]}>
        {activeSkill?.promptware && (
          <CrumbItem
            icon={<FileTextIcon aria-hidden />}
            current={scope.view === "promptware"}
            onSelect={() => navigate(activeSkill.promptware!.at)}
          >
            Promptware
          </CrumbItem>
        )}
        {activeSkill?.hasBaba && (
          <CrumbItem
            icon={<ActivityIcon aria-hidden />}
            current={scope.view === "audit"}
            onSelect={() => navigate(`${activeBase}/audit`)}
          >
            Audit
          </CrumbItem>
        )}
        <CrumbItem
          icon={<Settings2Icon aria-hidden />}
          current={scope.view === "settings"}
          onSelect={() => navigate(`${activeBase}/settings`)}
        >
          Settings
        </CrumbItem>
      </CrumbMenu>
    </>
  )
}

const PLACES = [
  { view: "skills", to: "/", icon: <BookOpenIcon aria-hidden /> },
  { view: "audit", to: "/audit", icon: <ActivityIcon aria-hidden /> },
  { view: "settings", to: "/settings", icon: <SlidersHorizontalIcon aria-hidden /> },
] as const

/** Leads back to the workspace picker. A modified click opens the picker in another browser tab, and this one stays. */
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
    callsElsewhere > 0 ? `${callsElsewhere} ${callsElsewhere === 1 ? "call waits" : "calls wait"} in another workspace` : ""

  return (
    <a
      href="/"
      data-slot="exit"
      aria-disabled={exiting || undefined}
      title={waiting ? `Exit to workspaces · ${waiting}` : "Exit to workspaces"}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
          return
        }
        e.preventDefault()
        onExit()
      }}
      className={cn(
        "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground",
        RING,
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
  /** Host calls waiting for the person in other workspaces. */
  readonly callsElsewhere: number
  readonly onExit: () => void
  readonly children: ReactNode
}) {
  const { workspace, navigate } = useStudio()
  const [nav, setNav] = useState<HTMLElement | null>(null)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const place = scope.kind === "workspace" ? scope.view : "skills"

  return (
    <PageBarContext.Provider value={{ nav, tools }}>
      <header
        data-slot="page-bar"
        className="flex h-bar shrink-0 items-center gap-1 border-b border-border-subtle bg-background px-2.5"
      >
        <nav aria-label="Breadcrumbs" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1">
          <span className="flex min-w-0 items-center max-sm:hidden">
            <Header.Crumb label={placeLabel(workspace)} onClick={() => navigate("/")} />
          </span>
          {scope.kind === "workspace" ? <Header.Title>{TITLES[scope.view]}</Header.Title> : <SkillCrumbs scope={scope} />}
          <div ref={setNav} className="flex min-w-0 items-center gap-1 empty:hidden" />
        </nav>

        <div ref={setTools} className="peer flex shrink-0 items-center gap-1.5 empty:hidden" />
        <span aria-hidden className="mx-1 hidden h-3.5 w-px bg-border-subtle peer-[&:not(:empty)]:block" />

        <div role="group" aria-label="Workspace pages" className="flex shrink-0 items-center gap-1">
          {PLACES.map(({ view, to, icon }) => (
            <Tooltip key={view}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={TITLES[view]}
                  aria-current={place === view ? "page" : undefined}
                  data-place={view}
                  onClick={() => navigate(to)}
                  className={cn(
                    "grid size-7 shrink-0 cursor-pointer place-items-center rounded-md transition-colors [&_svg]:size-3.5",
                    place === view
                      ? "bg-foreground/[0.08] text-foreground"
                      : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                    RING,
                  )}
                >
                  {icon}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{TITLES[view]}</TooltipContent>
            </Tooltip>
          ))}
        </div>
        <span aria-hidden className="mx-1 h-3.5 w-px bg-border-subtle" />
        <ExitButton exiting={exiting} callsElsewhere={callsElsewhere} onExit={onExit} />
      </header>

      <div data-slot="studio-page" data-view={scope.view} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </PageBarContext.Provider>
  )
}
