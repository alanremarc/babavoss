// What the bar offers on a skill's pages: its files, dimming, opening its baba, the ladder, and reading it again

import { PlayIcon, RefreshCwIcon } from "lucide-react"
import { Button } from "babavoss/ui"
import type { PromptDoc, SkillDetailView } from "../../../sdk/contracts/index.ts"
import type { SkillEntry } from "../../core/skill-entry.ts"
import type { Step } from "../../core/skill-steps.ts"
import { paths, type Level } from "../../core/zoom.ts"
import { useStudio } from "../../tab/context.ts"
import { Ladder } from "./ladder.tsx"

export function SkillTools({
  skill,
  entry,
  isSource,
  doc,
  dim,
  targets,
  level,
  onDim,
  onRescan,
}: {
  readonly skill: SkillDetailView | undefined
  readonly entry: SkillEntry | undefined
  /** The page shows a file of the skill, which is `doc` once it is read. */
  readonly isSource: boolean
  readonly doc: PromptDoc | undefined
  readonly dim: boolean
  readonly targets: readonly (Step | undefined)[]
  readonly level: Level
  readonly onDim: (dim: boolean) => void
  readonly onRescan: () => void
}) {
  const { continueSkill, navigate } = useStudio()

  return (
    <div className="flex items-center gap-1.5">
      {isSource && skill && skill.files.length > 1 && (
        <div className="hidden items-center gap-1 md:flex">
          {skill.files.map((f) => {
            const active = doc?.file === f.file

            return (
              <Button
                key={f.file}
                size="xs"
                variant={active ? "secondary" : "ghost"}
                onClick={() => navigate(paths.source(skill.slug, f.file))}
              >
                {f.file.replace(/^references\//, "")}
              </Button>
            )
          })}
        </div>
      )}
      {isSource && (
        <Button size="xs" variant={dim ? "secondary" : "ghost"} onClick={() => onDim(!dim)}>
          Dim mechanics
        </Button>
      )}
      {entry?.opensBabas && (
        <Button size="xs" variant="default" onClick={() => continueSkill(entry)}>
          <PlayIcon className="size-3" />
          <span className="max-sm:sr-only">Open baba</span>
        </Button>
      )}
      <span className="flex max-sm:hidden">
        <Ladder targets={targets} level={level} />
      </span>
      <Button
        size="icon-xs"
        variant="ghost"
        tip="Rescan skills"
        onClick={onRescan}
      >
        <RefreshCwIcon className="size-3.5" />
      </Button>
    </div>
  )
}
