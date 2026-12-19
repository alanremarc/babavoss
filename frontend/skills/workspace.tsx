// Level 1 · Skills (default `/` view): shows all workspace skills including rail UI skills with live/saved status and clean empty state

import { PlayIcon, ScanEyeIcon } from "lucide-react"
import { Button, cn, Content } from "babavoss/ui"
import type { ApiPageSummary } from "../../sdk/contracts/index.ts"
import type { SkillsView, SkillSummary } from "./salience/index.ts"
import { useStudio } from "../context.tsx"
import { iconFor } from "../icons.tsx"
import { ProjectPicker } from "../project-picker.tsx"
import { Column, Head, plural, Rows, ZoomRow } from "./parts.tsx"

export function hurtNote(counts: { readonly warnings: number; readonly openWinces: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

function SkillRow({
  skill,
  skillIcon,
  page,
}: {
  readonly skill: SkillSummary
  readonly skillIcon?: string
  readonly page?: ApiPageSummary
}) {
  const { openSkillPage } = useStudio()
  const hurts = skill.status === "warn"
  const note = hurtNote(skill.counts)
  const desc = skill.mapped ? skill.posture || skill.thesis || undefined : skill.draft ? "unbound draft" : "plain prose"
  const isLive = Boolean(page && page.runtime !== "closed")
  const hasSave = Boolean(page?.hasSave)

  return (
    <ZoomRow
      to={skill.at}
      hint={hurts && note ? note : undefined}
      leading={
        <span
          aria-hidden
          className={cn(
            "inline-flex h-[1.35em] w-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5",
            hurts ? "text-warning" : isLive ? "text-primary" : "text-muted-foreground",
          )}
        >
          {skill.hasBaba ? (
            iconFor(skillIcon)
          ) : (
            <span
              className={cn(
                "size-1.5 rounded-full",
                hurts ? "bg-warning" : skill.mapped ? "bg-foreground/30" : "bg-muted-foreground/25",
              )}
            />
          )}
        </span>
      }
      title={
        <span className="inline-flex items-baseline gap-2">
          <span className={cn(skill.mapped || skill.hasBaba ? "font-medium" : "text-muted-foreground")}>
            {skill.title}
          </span>
          {isLive ? (
            <span className="font-mono text-badge text-primary">
              {page?.runtime === "headless" ? "headless" : "open"}
            </span>
          ) : hasSave ? (
            <span className="font-mono text-badge text-subtle-foreground">saved</span>
          ) : null}
          {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
        </span>
      }
      subtitle={desc ? <span className="truncate">{desc}</span> : undefined}
      meta={!skill.mapped && skill.budget.rootLines > 0 ? `${skill.budget.rootLines}L` : undefined}
      action={
        skill.hasBaba ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={isLive ? `Focus ${skill.slug}` : `Open ${skill.slug}`}
            onClick={(e) => {
              e.stopPropagation()
              void openSkillPage(skill.slug)
            }}
            className="text-muted-foreground transition-colors group-hover:text-foreground hover:text-primary"
          >
            <PlayIcon className="size-3" />
          </Button>
        ) : undefined
      }
    />
  )
}

export function WorkspaceLevel({ root }: { readonly root: SkillsView }) {
  const { projects, activeProject, skills, pages, selectProject } = useStudio()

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

  const skillIcons = new Map(skills.map((s) => [s.name, s.icon]))
  const scopedPages = activeProject
    ? pages.filter((p) => p.projectDir === activeProject.path)
    : pages.filter((p) => !projects.some((proj) => proj.path === p.projectDir) || skills.some((s) => s.name === p.skill))
  const pageBySkill = new Map<string, ApiPageSummary>()
  for (const p of scopedPages) {
    const existing = pageBySkill.get(p.skill)
    if (!existing || (existing.runtime === "closed" && p.runtime !== "closed")) {
      pageBySkill.set(p.skill, p)
    }
  }

  const mappedSkills = root.skills.filter((skill) => skill.mapped || skill.status === "warn" || skill.hasBaba)
  const unmappedSkills = root.skills.filter((skill) => !skill.mapped && skill.status !== "warn" && !skill.hasBaba)
  const orderedSkills = [...mappedSkills, ...unmappedSkills]

  if (orderedSkills.length === 0) {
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
          <Head title="Skills" count={orderedSkills.length} />
          <Rows>
            {orderedSkills.map((skill) => (
              <SkillRow
                key={skill.slug}
                skill={skill}
                skillIcon={skillIcons.get(skill.slug)}
                page={pageBySkill.get(skill.slug)}
              />
            ))}
          </Rows>
        </section>
      </Column>
    </Content.Prose>
  )
}
