// The menu of the firmware of a folder: what it is for, a new baba from it, and its pages

import { type SkillEntry, skillPageOf } from "../core/skill-entry.ts"
import { skillPlace } from "../core/studio-routes.ts"
import { BlueprintAvatar } from "../parts/skill-face.tsx"
import { MenuAction, MenuActions, MenuHead } from "./menu.tsx"

export function SkillMenu({
  entry,
  go,
  onNew,
  close,
}: {
  readonly entry: SkillEntry
  /** Shows a page of it, in its folder. */
  readonly go: (place: string) => void
  /** Makes a new baba from it. */
  readonly onNew: () => void
  readonly close: () => void
}) {
  const then = (run: () => void) => () => {
    close()
    run()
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
          <MenuAction action="new-baba" onRun={then(onNew)}>
            New baba
          </MenuAction>
        )}
        <MenuAction action="show-skill" onRun={then(() => go(skillPageOf(entry)))}>
          Show skill
        </MenuAction>
        {entry.hasBlueprint && (
          <MenuAction action="skill-audit" onRun={then(() => go(skillPlace(entry.skill, "/audit")))}>
            Audit
          </MenuAction>
        )}
        {entry.hasSettings && (
          <MenuAction action="skill-settings" onRun={then(() => go(skillPlace(entry.skill, "/settings")))}>
            Settings
          </MenuAction>
        )}
      </MenuActions>
    </div>
  )
}
