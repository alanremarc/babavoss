// The home tab: a sidebar listing every workspace beside one content column for the workspace in view

import type { ReactNode } from "react"
import { cn, Header } from "babavoss/ui"
import { useStudio } from "./context.tsx"
import { WorkspaceList } from "./workspace-switcher.tsx"

export type HomeView = "skills" | "audit" | "settings"

export function BabavossPage({
  view,
  skill,
  children,
}: {
  /** What the content column shows: the skills column (and a skill's promptware), an audit, or settings. */
  readonly view: HomeView
  /** The skill a per-skill Audit or Settings view belongs to; null for the workspace-wide views. */
  readonly skill: { readonly slug: string; readonly title: string } | null
  readonly children: ReactNode
}) {
  const { navigate, projects, settings } = useStudio()

  // With no workspace registered there is nothing to list: the home tab is the workspace picker alone.
  if (projects.length === 0) {
    return <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
  }

  return (
    <div className={cn("flex h-full min-h-0 flex-1 overflow-hidden", settings.side === "right" && "flex-row-reverse")}>
      <nav
        aria-label="Workspaces"
        data-slot="workspace-list"
        className={cn(
          "flex w-60 shrink-0 flex-col overflow-hidden bg-sidebar max-md:w-48",
          settings.side === "right" ? "border-l border-border-subtle" : "border-r border-border-subtle",
        )}
      >
        <WorkspaceList view={skill ? "skills" : view} />
      </nav>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {skill && view !== "skills" && (
          <div
            data-slot="skill-crumbs"
            className="flex h-9 shrink-0 items-center gap-1 border-b border-border-subtle bg-background px-4"
          >
            <Header.Crumb label="Skills" onClick={() => navigate("/")} />
            <Header.Crumb label={skill.title} onClick={() => navigate(`/skills/${encodeURIComponent(skill.slug)}`)} />
            <Header.Title>{view === "audit" ? "Audit" : "Settings"}</Header.Title>
          </div>
        )}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  )
}
