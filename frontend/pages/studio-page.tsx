// A page under the HUD: one slim bar that names the page and holds its own tools, then the page

import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { ActivityIcon, SettingsIcon } from "lucide-react"
import { cn, Tooltip, TooltipContent, TooltipTrigger } from "babavoss/ui"
import { folderAt, folderLabel } from "../core/folders.ts"
import { AUDIT, folderOf, type PageScope, skillPlace } from "../core/studio-routes.ts"
import { parseZoom } from "../core/zoom.ts"
import { RING } from "../parts/ring.ts"
import { useStudio } from "../tab/context.ts"

const PageBarContext = createContext<{ readonly nav: HTMLElement | null; readonly tools: HTMLElement | null }>({
  nav: null,
  tools: null,
})

/** Puts a page's deeper breadcrumbs and its tools into the bar. */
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

export function StudioPage({ scope, children }: { readonly scope: PageScope; readonly children: ReactNode }) {
  const { bootstrap, folders, here, skillEntries, route, navigate } = useStudio()
  const [nav, setNav] = useState<HTMLElement | null>(null)
  const [tools, setTools] = useState<HTMLElement | null>(null)
  const skillSlug = scope.kind === "skill" ? scope.skillSlug : undefined
  const skill = skillEntries.find((e) => e.skill === skillSlug)
  const auditOf = folderOf(route)
  // Deeper levels of the Promptware add their own steps.
  const atSkill = scope.view === "promptware" && (parseZoom(route)?.level ?? 2) <= 2

  return (
    <PageBarContext.Provider value={{ nav, tools }}>
      <header
        data-slot="page-bar"
        className="flex h-bar shrink-0 items-center gap-1 border-b border-border-subtle bg-background px-2.5"
      >
        <nav aria-label="Breadcrumbs" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          {skillSlug ? (
            <>
              <Crumb
                first
                label={skill?.title ?? skillSlug}
                onClick={atSkill || !here ? undefined : () => navigate(skill?.promptware?.at ?? skillPlace(skillSlug))}
              />
              {scope.view === "audit" && <Crumb label="Audit" />}
            </>
          ) : (
            <>
              <Crumb first label={`${bootstrap.vossName} audit`} onClick={auditOf ? () => navigate(AUDIT) : undefined} />
              {auditOf && <Crumb label={folderLabel(folderAt(folders, auditOf))} />}
            </>
          )}
          <div ref={setNav} className="contents" />
        </nav>

        <div ref={setTools} className="flex shrink-0 items-center gap-1.5 empty:hidden" />
        {skillSlug && skill?.hasBlueprint && (
          <IconButton
            label={`${skill.title} audit`}
            slot="skill-audit"
            current={scope.view === "audit"}
            onClick={() => navigate(skillPlace(skillSlug, "/audit"))}
          >
            <ActivityIcon aria-hidden />
          </IconButton>
        )}
        {skillSlug && (
          <IconButton label={`${skill?.title ?? skillSlug} settings`} slot="settings" onClick={() => navigate(skillPlace(skillSlug, "/settings"))}>
            <SettingsIcon aria-hidden />
          </IconButton>
        )}
      </header>

      <div data-slot="studio-page" data-view={scope.view} className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </PageBarContext.Provider>
  )
}
