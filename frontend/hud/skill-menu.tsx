// The menu of a skill of the home this tab shows: what it is for, a new baba of it, and its pages

import { type SkillEntry, skillPageOf } from "../core/skill-entry.ts"
import { skillPlace } from "../core/studio-routes.ts"
import { BlueprintAvatar } from "../parts/skill-face.tsx"
import { useStudio } from "../tab/context.ts"
import { MenuAction, MenuActions, MenuHead } from "./menu.tsx"

export function SkillMenu({ entry, close }: { readonly entry: SkillEntry; readonly close: () => void }) {
  const { navigate, openBaba } = useStudio()
  const to = (place: string) => () => {
    close()
    navigate(place)
  }

  return (
    <div data-slot="skill-menu" data-skill={entry.skill} className="flex flex-col">
      <MenuHead mark={<BlueprintAvatar src={entry.avatar} className="h-5" />}>
        <span className="truncate font-semibold">{entry.skill}</span>
      </MenuHead>
      {entry.description && (
        <p className="line-clamp-4 px-3 pb-2.5 text-meta text-muted-foreground" title={entry.description}>
          {entry.description}
        </p>
      )}
      <MenuActions>
        {entry.opensBabas && (
          <MenuAction
            action="new-baba"
            onRun={() => {
              close()
              void openBaba(entry.skill)
            }}
          >
            New baba
          </MenuAction>
        )}
        <MenuAction action="show-skill" onRun={to(skillPageOf(entry))}>
          Show skill
        </MenuAction>
        {entry.hasBlueprint && (
          <MenuAction action="skill-audit" onRun={to(skillPlace(entry.skill, "/audit"))}>
            Audit
          </MenuAction>
        )}
        {entry.hasSettings && (
          <MenuAction action="skill-settings" onRun={to(skillPlace(entry.skill, "/settings"))}>
            Settings
          </MenuAction>
        )}
      </MenuActions>
    </div>
  )
}
