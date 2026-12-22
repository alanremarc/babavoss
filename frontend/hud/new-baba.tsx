// The skills of a home in its sheet: a click on one starts a new baba, and those that cannot start one show their page instead

import { useState } from "react"
import { ChevronRightIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import { BlueprintAvatar } from "../baba-avatar.tsx"
import { useStudio } from "../context.tsx"
import { HIGHLIGHT } from "../list-row.ts"
import { type SkillEntry, skillPageOf } from "../skill-entry.ts"
import { RING } from "../skills/parts.tsx"
import { Menu, MenuDots } from "./menu.tsx"
import { SkillMenu } from "./menus.tsx"
import { SHEET_ROW, SHEET_ROW_HOVER } from "./parts.tsx"

const CELLS = "grid grid-cols-3 max-[26rem]:grid-cols-2"

export function newBabaKey(skill: string): string {
  return `new-${skill}`
}

/** The face of a skill: the left half of the pill of its babas, and its name. */
function SkillFace({ entry, wide = false }: { readonly entry: SkillEntry; readonly wide?: boolean }) {
  return (
    <>
      <BlueprintAvatar src={entry.avatar} className="h-5" />
      <span className={cn("truncate", wide && "w-24 shrink-0 font-medium")}>{entry.skill}</span>
    </>
  )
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
  const { openBaba, openingSkills } = useStudio()
  const opening = openingSkills.has(entry.skill)

  return (
    <Menu
      menu={(close) => <SkillMenu entry={entry} close={close} />}
      id={`option-${newBabaKey(entry.skill)}`}
      role="option"
      aria-selected={highlighted}
      data-option={newBabaKey(entry.skill)}
      data-slot="new-baba"
      className={cn(
        "group/new flex min-w-0 items-center rounded-[7px] data-menu-open:bg-foreground/[0.07]",
        highlighted && HIGHLIGHT,
        opening && "baba-shimmer",
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        data-run=""
        disabled={opening}
        aria-label={`New ${entry.skill} baba`}
        title={described ? `New ${entry.skill} baba` : [`New ${entry.skill} baba`, entry.description].filter(Boolean).join("\n")}
        onClick={() => void openBaba(entry.skill)}
        className={cn(SHEET_ROW, "text-foreground")}
      >
        <SkillFace entry={entry} wide={described} />
        {described && <span className="min-w-0 flex-1 truncate text-meta text-muted-foreground">{entry.description}</span>}
      </button>
      <MenuDots
        label={`The ${entry.skill} skill: show it, its audit and settings`}
        className={cn(
          "w-6 opacity-0 group-hover/new:opacity-100 group-data-menu-open/new:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
          highlighted && "opacity-100",
        )}
      />
    </Menu>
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
    <section aria-label="Other skills" className="flex flex-col pt-1.5">
      <button
        type="button"
        aria-expanded={open}
        data-action="other-skills"
        onClick={() => setOpen((cur) => !cur)}
        className={cn(SHEET_ROW, "flex-none text-muted-foreground hover:text-foreground", RING)}
      >
        <ChevronRightIcon aria-hidden className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
        <span>Other skills</span>
        <span className="text-meta text-subtle-foreground tabular-nums">{entries.length}</span>
      </button>
      {open && (
        <div className={CELLS}>
          {entries.map((entry) => (
            <Menu
              key={entry.skill}
              menu={(close) => <SkillMenu entry={entry} close={close} />}
              data-slot="other-skill"
              className="flex min-w-0 rounded-[7px] data-menu-open:bg-foreground/[0.07]"
            >
              <button
                type="button"
                title={[`Show the ${entry.skill} skill`, entry.description].filter(Boolean).join("\n")}
                onClick={() => navigate(skillPageOf(entry))}
                className={cn(SHEET_ROW, SHEET_ROW_HOVER, "text-muted-foreground hover:text-foreground", RING)}
              >
                <SkillFace entry={entry} />
              </button>
            </Menu>
          ))}
        </div>
      )}
    </section>
  )
}
