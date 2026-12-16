// Level 1 · Workspace: one line a skill. Who it makes of its reader, its gate topology as a row of dots, and a single
// amber mark where something hurts; nothing of what a skill says shows until it is zoomed into. Skills found in the
// person's home folders stand apart below the project's, folded.
import { ChevronRightIcon, ScanEyeIcon } from "lucide-react"
import { Content, cn, usePref } from "babavoss/ui"
import type { GateKind, SkillsView, SkillSummary } from "../src/baba.ts"
import { Column, Head, RING, Rows, ZoomRow, plural } from "./parts.tsx"
import { skillsPref } from "./prefs.ts"

const MAX_DOTS = 8

/** What hurts in a skill, in words; empty where nothing does. */
export function hurtNote(counts: { warnings: number; openWinces: number; flagged: number }): string {
  return [
    counts.warnings > 0 ? plural(counts.warnings, "warning") : "",
    counts.openWinces > 0 ? plural(counts.openWinces, "wince") : "",
    counts.flagged > 0 ? `${counts.flagged} flagged` : "",
  ]
    .filter(Boolean)
    .join(" · ")
}

/** A skill's gate topology: a filled dot for each framing always loaded, a ring for each behind a gate. */
function GateDots({ gates }: { gates: GateKind[] }) {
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

function SkillRow({ skill, marked }: { skill: SkillSummary; marked: boolean }) {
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
    />
  )
}

/** A section folded until the person opens it, its state kept as a pref. */
function Folded({ label, pref, skills }: { label: string; pref: string; skills: SkillSummary[] }) {
  const [unfolded, setUnfolded] = usePref<boolean>(skillsPref(pref), false)

  if (skills.length === 0) return null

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

export function WorkspaceLevel({ root }: { root: SkillsView }) {
  const project = root.skills.filter((skill) => !skill.home)
  const shown = project.filter((skill) => skill.mapped || skill.status === "warn")
  const folded = project.filter((skill) => !skill.mapped && skill.status !== "warn")
  const marked = shown.some((skill) => skill.status === "warn")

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
        <Folded label="Unmapped" pref="showUnmapped" skills={folded} />
        <Folded label="From home" pref="showHome" skills={root.skills.filter((skill) => skill.home)} />
      </Column>
    </Content.Prose>
  )
}
