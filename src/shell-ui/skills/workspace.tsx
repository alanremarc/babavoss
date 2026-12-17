// Level 1 · Workspace: one line a skill — posture, gate topology dots, amber hurt mark, folded Unmapped/Home, and direct baba open

import { ChevronRightIcon, PlayIcon, ScanEyeIcon } from "lucide-react"
import { Button, cn, Content, usePref } from "babavoss/ui"
import type { GateKind, SkillsView, SkillSummary } from "../../core/index.ts"
import { useShell } from "../context.tsx"
import { Column, Head, plural, RING, Rows, ZoomRow } from "./parts.tsx"

const MAX_DOTS = 8

export function hurtNote(counts: { readonly warnings: number; readonly openWinces: number; readonly flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

function GateDots({ gates }: { readonly gates: readonly GateKind[] }) {
  const always = gates.filter((gate) => gate === "always").length
  const label = `${always} always loaded · ${gates.length - always} gated`

  return (
    <span role="img" aria-label={label} title={label} className="flex items-center gap-1">
      {gates.slice(0, MAX_DOTS).map((gate, index) => (
        <span
          key={index}
          className={cn("size-1.5 rounded-full", gate === "always" ? (always > 1 ? "bg-warning" : "bg-foreground/70") : "border border-foreground/40")}
        />
      ))}
      {gates.length > MAX_DOTS && <span className="text-badge">+{gates.length - MAX_DOTS}</span>}
    </span>
  )
}

function SkillRow({ skill, marked }: { readonly skill: SkillSummary; readonly marked: boolean }) {
  const { openSkillPage } = useShell()
  const hurts = skill.status === "warn"
  const note = hurtNote(skill.counts)

  return (
    <ZoomRow
      to={skill.at}
      hint={hurts && note ? note : undefined}
      leading={marked ? <span aria-hidden className={cn("size-1.5 shrink-0 self-center rounded-full", hurts ? "bg-warning" : "bg-transparent")} /> : undefined}
      title={
        <span className={cn(skill.mapped ? "font-medium" : "text-muted-foreground")}>
          {skill.title}
          {hurts && <span className="sr-only"> — {note || "needs a look"}</span>}
        </span>
      }
      subtitle={skill.mapped ? skill.posture || skill.thesis || undefined : skill.draft ? "unbound draft" : "plain prose"}
      meta={skill.mapped ? <GateDots gates={skill.gates} /> : skill.budget.rootLines > 0 ? `${skill.budget.rootLines}L` : undefined}
      action={
        skill.hasBaba ? (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            tip={`Open ${skill.slug} page`}
            onClick={(e) => {
              e.stopPropagation()
              void openSkillPage(skill.slug)
            }}
            className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          >
            <PlayIcon className="size-3" />
          </Button>
        ) : undefined
      }
    />
  )
}

function Folded({ label, pref, skills }: { readonly label: string; readonly pref: string; readonly skills: readonly SkillSummary[] }) {
  const [unfolded, setUnfolded] = usePref<boolean>(`babavoss.skills.${pref}`, false)

  if (skills.length === 0) {
    return null
  }

  return (
    <section className="flex flex-col">
      <button
        type="button"
        aria-expanded={unfolded}
        onClick={() => setUnfolded(!unfolded)}
        className={cn("flex cursor-pointer items-center gap-1 self-start rounded-sm pb-1 text-muted-foreground hover:text-foreground", RING)}
      >
        <span className="text-badge font-semibold tracking-wider uppercase">{label}</span>
        <span className="font-mono text-badge tabular-nums opacity-70">{skills.length}</span>
        <ChevronRightIcon aria-hidden className={cn("size-glyph transition-transform motion-reduce:transition-none", unfolded && "rotate-90")} />
      </button>
      {unfolded && (
        <Rows>
          {skills.map((skill) => (
            <SkillRow key={skill.slug} skill={skill} marked={false} />
          ))}
        </Rows>
      )}
    </section>
  )
}

export function WorkspaceLevel({ root }: { readonly root: SkillsView }) {
  const { pages, openSkillPage } = useShell()
  const project = root.skills.filter((skill) => !skill.home)
  const shown = project.filter((skill) => skill.mapped || skill.status === "warn" || skill.hasBaba)
  const folded = project.filter((skill) => !skill.mapped && skill.status !== "warn" && !skill.hasBaba)
  const marked = shown.some((skill) => skill.status === "warn")
  const closedSaved = pages.filter((p) => p.runtime === "closed" && p.hasSave)

  if (root.skills.length === 0) {
    return (
      <Content.Empty icon={<ScanEyeIcon />} title="No skills found">
        A skill appears here as soon as its SKILL.md is on disk; one written in Salience GFM is mapped as it is saved.
      </Content.Empty>
    )
  }

  return (
    <Content.Prose>
      <Column>
        <section className="flex flex-col">
          <Head title="Skills" count={shown.length} />
          {shown.length > 0 ? (
            <Rows>
              {shown.map((skill) => (
                <SkillRow key={skill.slug} skill={skill} marked={marked} />
              ))}
            </Rows>
          ) : (
            <p className="text-body text-muted-foreground">No skill here is written in Salience GFM yet.</p>
          )}
        </section>

        {closedSaved.length > 0 && (
          <section className="flex flex-col">
            <Head title="Recent saved pages" count={closedSaved.length} />
            <Rows>
              {closedSaved.slice(0, 8).map((p) => (
                <div
                  key={p.pageId}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-foreground/[0.04]"
                >
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-meta text-muted-foreground">{p.pageId}</span>
                    <span className="text-body font-medium text-foreground">{p.skill}</span>
                    <span className="font-mono text-badge text-muted-foreground">gen {p.gen}</span>
                  </div>
                  <Button size="xs" variant="ghost" onClick={() => void openSkillPage(p.skill, { pageId: p.pageId })}>
                    Resume
                  </Button>
                </div>
              ))}
            </Rows>
          </section>
        )}

        <Folded label="Unmapped" pref="showUnmapped" skills={folded} />
        <Folded label="From home" pref="showHome" skills={root.skills.filter((skill) => skill.home)} />
      </Column>
    </Content.Prose>
  )
}
