// Level 1 · Skills, the home page of a workspace: the audit at a glance, then every skill with its status, a play button, and its tasks on demand

import { useState } from "react"
import { ChevronRightIcon, PlayIcon, PlusIcon, RefreshCwIcon, ScanEyeIcon } from "lucide-react"
import { Button, cn, Content } from "babavoss/ui"
import { AuditWidget } from "../audit-widget.tsx"
import { useStudio } from "../context.tsx"
import type { SkillEntry } from "../skill-entry.ts"
import { TabPill } from "../tab-pill.tsx"
import { Column, Head, plural, RING, Rows, ZoomRow } from "./parts.tsx"

export function hurtNote(counts: { readonly warnings: number; readonly openWinces: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

/** "open" and "saved" name a single task; more of them are counted. */
function countLabel(n: number, word: string): string {
  return n === 0 ? "" : n === 1 ? word : `${n} ${word}`
}

function SkillTasks({ entry }: { readonly entry: SkillEntry }) {
  const { openSkillTask } = useStudio()

  return (
    <div data-slot="skill-tasks" className="mb-1.5 ml-8 flex flex-col">
      {[...entry.openTabs, ...entry.savedTabs].map((tab) => (
        <TabPill
          key={tab.taskId}
          tab={tab}
          variant="row"
          meta={tab.runtime === "closed" && !tab.open ? "saved" : tab.runtime === "headless" ? "headless" : "open"}
          onSelect={(taskId) => void openSkillTask(entry.skill, { taskId })}
        />
      ))}
      <button
        type="button"
        data-action="new-task"
        onClick={() => void openSkillTask(entry.skill)}
        className={cn(
          "flex h-7 cursor-pointer items-center gap-1.5 pr-2 pl-1.5 text-left text-meta text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground",
          RING,
        )}
      >
        <span aria-hidden className="grid size-4 shrink-0 place-items-center">
          <PlusIcon className="size-3.5" />
        </span>
        New task
      </button>
    </div>
  )
}

function SkillRow({ entry }: { readonly entry: SkillEntry }) {
  const { continueSkill, openingSkills } = useStudio()
  const [expanded, setExpanded] = useState(false)
  const pw = entry.promptware
  const hurts = pw?.status === "warn"
  const note = pw ? hurtNote(pw.counts) : ""
  const desc = !pw
    ? entry.description
    : pw.mapped
      ? pw.posture || pw.thesis
      : pw.draft
        ? "unbound draft"
        : "plain prose"
  const openCount = entry.openTabs.length
  const hasTasks = openCount + entry.savedTabs.length > 0
  const opening = openingSkills.has(entry.skill)

  return (
    <div data-slot="skill-row" data-skill={entry.skill}>
      <ZoomRow
        to={pw?.at ?? `/skills/${encodeURIComponent(entry.skill)}/settings`}
        hint={hurts && note ? note : undefined}
        className={opening ? "baba-shimmer" : undefined}
        leading={
          <span aria-hidden className="inline-flex h-[1.35em] w-3.5 shrink-0 items-center justify-center">
            <span
              className={cn(
                "size-1.5 rounded-full",
                hurts
                  ? "bg-warning"
                  : openCount > 0
                    ? "bg-primary"
                    : pw?.mapped || entry.hasBaba
                      ? "bg-foreground/30"
                      : "bg-muted-foreground/25",
              )}
            />
          </span>
        }
        title={
          <span className="inline-flex items-baseline gap-2">
            <span className={cn(pw?.mapped || entry.hasBaba ? "font-medium" : "text-muted-foreground")}>{entry.title}</span>
            {openCount > 0 && <span className="font-mono text-badge text-primary">{countLabel(openCount, "open")}</span>}
            {entry.savedTabs.length > 0 && (
              <span className="font-mono text-badge text-subtle-foreground">{countLabel(entry.savedTabs.length, "saved")}</span>
            )}
            {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
          </span>
        }
        subtitle={desc ? <span className="truncate">{desc}</span> : undefined}
        meta={pw && !pw.mapped && pw.budget.rootLines > 0 ? `${pw.budget.rootLines}L` : undefined}
        action={
          entry.hasUi ? (
            <>
              {hasTasks && (
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  data-action="tasks"
                  tip={expanded ? "Hide tasks" : "Show tasks"}
                  aria-expanded={expanded}
                  onClick={() => setExpanded((cur) => !cur)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <ChevronRightIcon className={cn("size-3 transition-transform", expanded && "rotate-90")} />
                </Button>
              )}
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                data-action="play"
                disabled={opening}
                tip={hasTasks ? `Continue ${entry.skill}` : `Start ${entry.skill}`}
                onClick={() => continueSkill(entry)}
                className="text-muted-foreground transition-colors group-hover:text-foreground hover:text-primary"
              >
                <PlayIcon className="size-3" />
              </Button>
            </>
          ) : undefined
        }
      />
      {expanded && hasTasks && <SkillTasks entry={entry} />}
    </div>
  )
}

export function WorkspaceLevel() {
  const { skillEntries, refreshCore } = useStudio()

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
        <AuditWidget />
        <section className="flex flex-col">
          <Head title="Skills" count={skillEntries.length}>
            <Button size="icon-xs" variant="ghost" tip="Rescan skills" onClick={() => void refreshCore()} className="text-muted-foreground">
              <RefreshCwIcon className="size-3" />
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
