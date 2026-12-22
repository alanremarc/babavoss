// The skills of a home on its page: those that open a new baba, and one quiet line for the others

import { useState } from "react"
import { ChevronRightIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { BlueprintAvatar } from "./baba-avatar.tsx"
import { useStudio } from "./context.tsx"
import { HIGHLIGHT, ROW, ROW_ICON } from "./list-row.ts"
import { type SkillEntry, skillPageOf } from "./skill-entry.ts"
import { RING } from "./skills/parts.tsx"

const CELLS = "grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]"

export function newBabaKey(skill: string): string {
  return `new-${skill}`
}

function NewBabaOption({
  entry,
  described,
  highlighted,
}: {
  readonly entry: SkillEntry
  readonly described: boolean
  readonly highlighted: boolean
}) {
  const { navigate, openBaba, openingSkills } = useStudio()
  const opening = openingSkills.has(entry.skill)

  return (
    <div
      id={`option-${newBabaKey(entry.skill)}`}
      role="option"
      aria-selected={highlighted}
      data-option={newBabaKey(entry.skill)}
      data-slot="new-baba"
      className={cn("group flex min-w-0 items-center rounded-[5px]", highlighted && HIGHLIGHT, opening && "baba-shimmer")}
    >
      <button
        type="button"
        tabIndex={-1}
        data-run=""
        disabled={opening}
        aria-label={`New ${entry.skill} baba`}
        title={described ? undefined : entry.description}
        onClick={() => void openBaba(entry.skill)}
        className={cn(ROW, "text-foreground")}
      >
        <BlueprintAvatar src={entry.avatar} className="h-4.5" />
        <span className={cn("truncate", described && "w-28 shrink-0 font-medium")}>{entry.skill}</span>
        {described && <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">{entry.description}</span>}
      </button>
      <button
        type="button"
        aria-label={`Show the ${entry.skill} skill`}
        title="Show skill"
        onClick={() => navigate(skillPageOf(entry))}
        className={cn(
          "grid h-7 w-6 shrink-0 cursor-pointer place-items-center rounded-[5px] text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100",
          highlighted && "opacity-100",
          RING,
        )}
      >
        <ChevronRightIcon className="size-3.5" aria-hidden />
      </button>
    </div>
  )
}

export function NewBabaOptions({
  entries,
  described = false,
  highlight,
}: {
  readonly entries: readonly SkillEntry[]
  /** One row per skill with what it is for, where there is no baba yet to show it. */
  readonly described?: boolean
  readonly highlight: string | null
}) {
  return (
    <div className={described ? "flex flex-col" : CELLS}>
      {entries.map((entry) => (
        <NewBabaOption
          key={entry.skill}
          entry={entry}
          described={described}
          highlighted={highlight === newBabaKey(entry.skill)}
        />
      ))}
    </div>
  )
}

/** Skills with instructions only, or whose blueprint has nothing to show here. Each leads to its page. */
export function OtherSkills({ entries }: { readonly entries: readonly SkillEntry[] }) {
  const { navigate } = useStudio()
  const [open, setOpen] = useState(false)

  if (entries.length === 0) {
    return null
  }

  return (
    <section aria-label="Other skills" className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        data-action="other-skills"
        onClick={() => setOpen((cur) => !cur)}
        className={cn(ROW, "flex-none text-muted-foreground hover:text-foreground", RING)}
      >
        <span aria-hidden className={ROW_ICON}>
          <ChevronRightIcon className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        </span>
        <span>Other skills</span>
        <span className="text-meta text-subtle-foreground tabular-nums">{entries.length}</span>
      </button>
      {open && (
        <div className={CELLS}>
          {entries.map((entry) => (
            <button
              key={entry.skill}
              type="button"
              title={entry.description}
              onClick={() => navigate(skillPageOf(entry))}
              className={cn(ROW, "pl-9 text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground", RING)}
            >
              <span className="truncate">{entry.skill}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
