// Flat full-screen-inset modal for shell views (Audit, Settings, Permissions, Promptware) with interactive workspace/skill/view breadcrumbs

import { useEffect, type ReactNode } from "react"
import {
  ActivityIcon,
  CheckIcon,
  ChevronDownIcon,
  FileTextIcon,
  LayersIcon,
  PlusIcon,
  Settings2Icon,
  ShieldIcon,
  XIcon,
} from "lucide-react"
import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { WorkspaceAvatar } from "./workspace-icon.tsx"

export type ModalScope =
  | { readonly kind: "workspace"; readonly view: "skills" | "audit" | "settings" | "permissions" }
  | { readonly kind: "skill"; readonly skillSlug: string; readonly view: "promptware" | "audit" | "settings" }
  | { readonly kind: "new-workspace" }

const CRUMB_BTN =
  "inline-flex h-6 max-w-44 cursor-pointer items-center gap-1.5 rounded-[4px] px-1.5 text-meta transition-colors outline-none hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-ring"

function Sep() {
  return (
    <span aria-hidden className="px-0.5 text-meta text-subtle-foreground/60 select-none">
      /
    </span>
  )
}

export function StudioModal({
  scope,
  suspended = false,
  onClose,
  children,
}: {
  readonly scope: ModalScope
  /** When true (e.g. Start Menu is open above this modal), defer Esc handling to the higher overlay. */
  readonly suspended?: boolean
  readonly onClose: () => void
  readonly children: ReactNode
}) {
  const { projects, activeProject, settings, skillEntries, selectProject, navigate } = useStudio()

  useEffect(() => {
    if (suspended) {
      return
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) {
        return
      }
      if (
        document.querySelector(
          '[data-slot="dialog-content"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="context-menu-content"]',
        )
      ) {
        return
      }
      e.preventDefault()
      onClose()
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [suspended, onClose])

  const activeSkill =
    scope.kind === "skill" ? skillEntries.find((e) => e.skill === scope.skillSlug) ?? null : null
  const skillTitle = scope.kind === "skill" ? activeSkill?.title ?? scope.skillSlug : null

  const workspaceLabel = activeProject?.name ?? "Workspace"
  const workspaceIcon = activeProject ? settings.workspaceIcon ?? activeProject.icon : undefined
  const workspaceColor = activeProject ? settings.workspaceColor ?? activeProject.iconColor : undefined
  const workspaceFgColor = activeProject ? settings.workspaceIconColor ?? activeProject.iconFgColor : undefined

  const viewLabel =
    scope.kind === "new-workspace"
      ? "New workspace"
      : scope.view === "skills"
        ? "Skills"
        : scope.view === "audit"
          ? "Audit"
          : scope.view === "settings"
            ? "Settings"
            : scope.view === "permissions"
              ? "Permissions"
              : "Promptware"

  const ariaTitle =
    scope.kind === "new-workspace"
      ? "New workspace"
      : scope.kind === "skill"
        ? `${workspaceLabel} · ${skillTitle} · ${viewLabel}`
        : `${workspaceLabel} · ${viewLabel}`

  const switchWorkspace = (slug: string) => {
    selectProject(slug)
    if (scope.kind === "skill") {
      // Skill slugs may differ across workspaces; land cleanly on the matching workspace view.
      navigate(scope.view === "settings" ? "/settings" : scope.view === "audit" ? "/audit" : "/skills")
    } else if (scope.kind === "new-workspace") {
      navigate("/skills")
    }
  }

  const switchSkill = (targetSlug: string) => {
    const target = skillEntries.find((e) => e.skill === targetSlug)
    const base = `/skills/${encodeURIComponent(targetSlug)}`
    if (scope.kind === "skill") {
      if (scope.view === "audit" && target?.hasBaba) {
        navigate(`${base}/audit`)

        return
      }
      if (scope.view === "settings") {
        navigate(`${base}/settings`)

        return
      }
      if (scope.view === "promptware" && target?.promptware) {
        navigate(target.promptware.at)

        return
      }
    }
    if (target?.promptware) {
      navigate(target.promptware.at)
    } else if (target?.hasBaba) {
      navigate(`${base}/audit`)
    } else if (target?.hasSettings) {
      navigate(`${base}/settings`)
    }
  }

  return (
    <div
      data-slot="studio-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
      className="absolute inset-0 z-[25] flex items-stretch justify-center bg-well/92 p-3 sm:p-5"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaTitle}
        data-slot="studio-modal"
        className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-background"
      >
        <header
          data-slot="studio-modal-header"
          className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-sidebar/60 px-2.5"
        >
          <nav aria-label="Shell view navigation" className="flex min-w-0 items-center gap-0.5">
            {/* Persistent workspace anchor: avatar + name, opens workspace switcher & up-level jumps */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-slot="modal-crumb-workspace"
                  className={cn(
                    CRUMB_BTN,
                    scope.kind === "workspace" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <WorkspaceAvatar
                    name={workspaceLabel}
                    icon={workspaceIcon}
                    color={workspaceColor}
                    iconColor={workspaceFgColor}
                    size="sm"
                  />
                  <span className="truncate font-medium">{workspaceLabel}</span>
                  <ChevronDownIcon className="size-3 shrink-0 opacity-50" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" sideOffset={6} className="min-w-52">
                {scope.kind === "skill" && (
                  <>
                    <DropdownMenuLabel className="text-badge font-normal text-subtle-foreground">
                      {workspaceLabel}
                    </DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => navigate("/skills")}>
                      <LayersIcon aria-hidden />
                      Workspace skills
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate("/audit")}>
                      <ActivityIcon aria-hidden />
                      Workspace audit
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => navigate("/settings")}>
                      <Settings2Icon aria-hidden />
                      Workspace settings
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuLabel className="text-badge font-normal text-subtle-foreground">
                  Switch workspace
                </DropdownMenuLabel>
                {projects.map((proj) => {
                  const isCurrent = proj.slug === activeProject?.slug

                  return (
                    <DropdownMenuItem
                      key={proj.slug}
                      onSelect={() => {
                        if (!isCurrent) {
                          switchWorkspace(proj.slug)
                        }
                      }}
                      className="gap-2"
                    >
                      <WorkspaceAvatar
                        name={proj.name}
                        icon={isCurrent ? workspaceIcon : proj.icon}
                        color={isCurrent ? workspaceColor : proj.iconColor}
                        iconColor={isCurrent ? workspaceFgColor : proj.iconFgColor}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1 truncate">{proj.name}</span>
                      {proj.isGit && proj.branch && (
                        <span className="max-w-24 truncate font-mono text-badge text-subtle-foreground">
                          {proj.branch}
                        </span>
                      )}
                      {isCurrent && <CheckIcon className="size-3.5 shrink-0 text-foreground" aria-hidden />}
                    </DropdownMenuItem>
                  )
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate("/workspaces/new")}>
                  <PlusIcon aria-hidden />
                  New workspace…
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Sep />

            {/* Skill crumb when scoped to a skill: switch across skills in the current workspace */}
            {scope.kind === "skill" && (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      data-slot="modal-crumb-skill"
                      className={cn(CRUMB_BTN, "text-muted-foreground hover:text-foreground")}
                    >
                      <span className="truncate">{skillTitle}</span>
                      <ChevronDownIcon className="size-3 shrink-0 opacity-50" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" sideOffset={6} className="max-h-72 min-w-48 overflow-y-auto">
                    <DropdownMenuLabel className="text-badge font-normal text-subtle-foreground">
                      Skills in {workspaceLabel}
                    </DropdownMenuLabel>
                    {skillEntries.map((entry) => {
                      const isCurrent = entry.skill === scope.skillSlug

                      return (
                        <DropdownMenuItem
                          key={entry.skill}
                          onSelect={() => switchSkill(entry.skill)}
                          className="gap-2"
                        >
                          <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                          {isCurrent && <CheckIcon className="size-3.5 shrink-0 text-foreground" aria-hidden />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>

                <Sep />
              </>
            )}

            {/* View slice switcher (or plain title for New workspace) */}
            {scope.kind === "new-workspace" ? (
              <span className="inline-flex h-6 items-center px-1.5 text-meta font-medium text-foreground">
                New workspace
              </span>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-slot="modal-crumb-view"
                    className={cn(CRUMB_BTN, "font-medium text-foreground")}
                  >
                    <span className="truncate">{viewLabel}</span>
                    <ChevronDownIcon className="size-3 shrink-0 opacity-50" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" sideOffset={6} className="min-w-44">
                  {scope.kind === "workspace" ? (
                    <>
                      <DropdownMenuItem onSelect={() => navigate("/skills")}>
                        <LayersIcon aria-hidden />
                        <span className="flex-1">Skills</span>
                        {scope.view === "skills" && <CheckIcon className="size-3.5" aria-hidden />}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => navigate("/audit")}>
                        <ActivityIcon aria-hidden />
                        <span className="flex-1">Audit</span>
                        {scope.view === "audit" && <CheckIcon className="size-3.5" aria-hidden />}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => navigate("/settings")}>
                        <Settings2Icon aria-hidden />
                        <span className="flex-1">Settings</span>
                        {scope.view === "settings" && <CheckIcon className="size-3.5" aria-hidden />}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => navigate("/permissions")}>
                        <ShieldIcon aria-hidden />
                        <span className="flex-1">Permissions</span>
                        {scope.view === "permissions" && <CheckIcon className="size-3.5" aria-hidden />}
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <>
                      {activeSkill?.promptware && (
                        <DropdownMenuItem onSelect={() => navigate(activeSkill.promptware!.at)}>
                          <FileTextIcon aria-hidden />
                          <span className="flex-1">Promptware</span>
                          {scope.view === "promptware" && <CheckIcon className="size-3.5" aria-hidden />}
                        </DropdownMenuItem>
                      )}
                      {activeSkill?.hasBaba && (
                        <DropdownMenuItem
                          onSelect={() => navigate(`/skills/${encodeURIComponent(scope.skillSlug)}/audit`)}
                        >
                          <ActivityIcon aria-hidden />
                          <span className="flex-1">Audit</span>
                          {scope.view === "audit" && <CheckIcon className="size-3.5" aria-hidden />}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        onSelect={() => navigate(`/skills/${encodeURIComponent(scope.skillSlug)}/settings`)}
                      >
                        <Settings2Icon aria-hidden />
                        <span className="flex-1">Settings</span>
                        {scope.view === "settings" && <CheckIcon className="size-3.5" aria-hidden />}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </nav>

          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip="Close (Esc)"
            aria-label={`Close ${ariaTitle}`}
            data-slot="studio-modal-close"
            onClick={onClose}
            className="h-6 w-6 shrink-0 text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
          >
            <XIcon className="size-3.5" aria-hidden />
          </Button>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
          {children}
        </div>
      </div>
    </div>
  )
}
