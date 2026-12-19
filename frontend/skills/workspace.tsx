// Level 1 · Skills column (default `/` view): every skill of the workspace, each followed by its stash of saved tabs to pop or drop

import { useContext } from "react"
import { ActivityIcon, PlusIcon, RefreshCwIcon, ScanEyeIcon, Settings2Icon } from "lucide-react"
import { Button, cn, Content } from "babavoss/ui"
import { useStudio } from "../context.tsx"
import { ProjectPicker } from "../project-picker.tsx"
import type { SkillEntry } from "../skill-entry.ts"
import { TabPill } from "../tab-pill.tsx"
import { CameFromContext, Column, Head, plural, Rows } from "./parts.tsx"

export function hurtNote(counts: { readonly warnings: number; readonly openWinces: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

const ACTION = "size-6 shrink-0 rounded-md text-muted-foreground hover:bg-foreground/[0.08] hover:text-foreground"
const ON_HOVER = "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"

function SkillRow({ entry }: { readonly entry: SkillEntry }) {
  const { activeProject, navigate, openingSkills, openSkillPage } = useStudio()
  const cameFrom = useContext(CameFromContext)
  const pw = entry.promptware
  const hurts = pw?.status === "warn"
  const note = pw ? hurtNote(pw.counts) : ""
  const desc = pw
    ? pw.mapped
      ? pw.posture || pw.thesis || undefined
      : pw.draft
        ? "unbound draft"
        : "plain prose"
    : entry.description || undefined
  const base = `/skills/${encodeURIComponent(entry.skill)}`
  const isOpening = openingSkills.has(entry.skill)
  const projectOpts = activeProject ? { projectSlug: activeProject.slug } : {}

  return (
    <div data-slot="skill-row" data-skill={entry.skill} className="flex flex-col">
      <div
        className={cn(
          "group/row relative flex items-center rounded-md pr-1.5 transition-colors hover:bg-accent/60 has-[[data-zoom-row]:focus-visible]:bg-accent",
          pw && cameFrom.has(pw.at) && "bg-foreground/[0.04]",
        )}
      >
        <button
          type="button"
          data-zoom-row={pw ? "" : undefined}
          data-route={pw?.at}
          disabled={!pw}
          title={hurts && note ? note : pw ? undefined : "No SKILL.md for this skill"}
          onClick={() => pw && navigate(pw.at)}
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 text-start outline-none disabled:cursor-default"
        >
          <span
            aria-hidden
            className={cn(
              "inline-flex h-[1.35em] w-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5",
              hurts ? "text-warning" : "text-muted-foreground",
            )}
          >
            {entry.hasBaba ? (
              entry.icon
            ) : (
              <span
                className={cn(
                  "size-1.5 rounded-full",
                  hurts ? "bg-warning" : pw?.mapped ? "bg-foreground/30" : "bg-muted-foreground/25",
                )}
              />
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span
              className={cn(
                "truncate text-body",
                pw?.mapped || entry.hasBaba ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {entry.title}
              {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
            </span>
            {desc && <span className="truncate text-meta text-muted-foreground">{desc}</span>}
          </span>
        </button>
        {entry.hasBaba && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`Audit · ${entry.title}`}
            aria-label={`Audit for ${entry.title}`}
            data-action="audit"
            onClick={() => navigate(`${base}/audit`)}
            className={cn(ACTION, ON_HOVER)}
          >
            <ActivityIcon className="size-3.5" aria-hidden />
          </Button>
        )}
        {entry.hasSettings && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`Settings · ${entry.title}`}
            aria-label={`Settings for ${entry.title}`}
            data-action="settings"
            onClick={() => navigate(`${base}/settings`)}
            className={cn(ACTION, ON_HOVER)}
          >
            <Settings2Icon className="size-3.5" aria-hidden />
          </Button>
        )}
        {entry.hasUi && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`New ${entry.title} tab`}
            aria-label={`New ${entry.skill} tab`}
            aria-busy={isOpening || undefined}
            data-action="new-tab"
            onClick={() => void openSkillPage(entry.skill, projectOpts)}
            className={cn(ACTION, isOpening && "baba-shimmer pointer-events-none bg-foreground/[0.05]")}
          >
            <PlusIcon className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>

      {/* The stash: saved tabs only. A click pops one into the strip; its avatar menu drops it. */}
      {entry.savedTabs.length > 0 && (
        <div data-slot="tab-stash" className="flex flex-wrap items-center gap-1 pt-0.5 pb-2 pl-7">
          {entry.savedTabs.map((tab) => (
            <TabPill
              key={tab.pageId}
              tab={tab}
              onSelect={(pageId) => void openSkillPage(entry.skill, { pageId, ...projectOpts })}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export function WorkspaceLevel() {
  const { projects, skillEntries, selectProject, refreshCore } = useStudio()

  if (projects.length === 0) {
    return (
      <div className="stable-gutter flex min-h-0 flex-1 justify-center overflow-y-auto px-6 pt-[14vh] pb-12">
        <div className="w-full max-w-md self-start">
          <ProjectPicker
            existingProjects={projects}
            autoFocus
            canClose={false}
            onSelectExisting={(proj) => selectProject(proj.slug)}
            onAdded={(created) => selectProject(created.slug)}
            className="rounded-none border-0 bg-transparent"
          />
        </div>
      </div>
    )
  }

  if (skillEntries.length === 0) {
    return (
      <Content.Empty icon={<ScanEyeIcon />} title="No skills in this workspace">
        Add a SKILL.md under skills/ or .agents/skills/ — it appears here automatically.
      </Content.Empty>
    )
  }

  return (
    <Content.Prose className="stable-gutter">
      <Column>
        <section className="flex flex-col">
          <Head title="Skills" count={skillEntries.length}>
            <Button
              size="icon-xs"
              variant="ghost"
              tip="Rescan skills"
              aria-label="Rescan skills"
              onClick={() => void refreshCore()}
              className="text-muted-foreground hover:text-foreground"
            >
              <RefreshCwIcon className="size-3.5" aria-hidden />
            </Button>
          </Head>
          <Rows>
            {skillEntries.map((entry) => (
              <SkillRow key={entry.skill} entry={entry} />
            ))}
          </Rows>
        </section>
      </Column>
    </Content.Prose>
  )
}
