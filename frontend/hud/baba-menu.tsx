// The menu of one baba: who it is, what changed in it last, how an agent addresses it, and everything the person can do to it

import { type ReactNode, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { BabaNameField } from "../baba-name-field.tsx"
import { babaName, babaSubject, changedAt, changeSentence, isAwake, isOpen, timeAgo } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { skillPageOf } from "../skill-entry.ts"
import { RING } from "../skills/parts.tsx"
import { MenuAction, MenuActions, MenuActionTwice, MenuAddresses, MenuHead, MenuNote } from "./menu.tsx"

/** The state of a baba in a word or two. */
export function statusOf(baba: ApiBabaSummary): string {
  return baba.runsElsewhere ? "Awake in another voss" : isAwake(baba) ? "Awake" : "Asleep"
}

/** What changed in a baba last, in words. */
export function changeOf(baba: ApiBabaSummary): string {
  return baba.change ? changeSentence(baba.change) : baba.gen === 0 ? "Nothing changed yet" : ""
}

/** What every menu of a baba says before its actions. `name` stands in for the name while the person edits it. */
function About({ baba, name, old }: { readonly baba: ApiBabaSummary; readonly name?: ReactNode; readonly old?: ReactNode }) {
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const subject = babaSubject(baba)
  const change = changeOf(baba)

  return (
    <>
      <MenuHead mark={<BabaAvatar baba={baba} muted={!awake} className="h-5" />}>
        {name ?? (
          <>
            <span className="max-w-[45%] shrink-0 truncate font-semibold">{babaName(baba)}</span>
            {subject && <span className="min-w-0 truncate text-muted-foreground">{subject}</span>}
            <span className="ml-auto shrink-0 pl-1 text-meta text-subtle-foreground">{statusOf(baba)}</span>
          </>
        )}
      </MenuHead>
      <MenuNote>
        <span className="line-clamp-2 min-w-0" title={change}>
          {[change, timeAgo(changedAt(baba))].filter(Boolean).join(", ")}
        </span>
      </MenuNote>
      {old}
      <MenuAddresses address={baba.address ?? baba.babaId} />
    </>
  )
}

/** The menu of a baba of the home this tab shows. */
export function BabaMenu({
  baba,
  inView,
  onPick,
  close,
}: {
  readonly baba: ApiBabaSummary
  /** This tab shows the baba now. */
  readonly inView: boolean
  readonly onPick: (baba: ApiBabaSummary) => void
  readonly close: () => void
}) {
  const { closeBaba, deleteBaba, loadingIds, navigate, redrawBaba, reloadBaba, resetBaba, skillEntries, undoReset } = useStudio()
  const [renaming, setRenaming] = useState(false)
  const skill = skillEntries.find((entry) => entry.skill === baba.skill)
  const retrying = loadingIds.has(baba.babaId)

  const then = (run: () => unknown) => () => {
    close()
    void run()
  }

  return (
    <div data-slot="baba-menu" data-baba-id={baba.babaId} className="flex flex-col">
      <About
        baba={baba}
        name={renaming ? <BabaNameField baba={baba} onDone={() => setRenaming(false)} className="-ml-1 h-6 min-w-0 flex-1 px-1" /> : undefined}
        old={
          baba.updateFailed && (
            <MenuNote className="gap-2">
              <span className="min-w-0 truncate" title={baba.updateFailed}>
                <span className="text-warning">Runs its old code.</span> {baba.updateFailed}
              </span>
              <button
                type="button"
                data-action="retry-update"
                disabled={retrying}
                onClick={() => void reloadBaba(baba.babaId)}
                className={cn("shrink-0 cursor-pointer rounded-[3px] text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground", RING)}
              >
                {retrying ? "Trying again" : "Try again"}
              </button>
            </MenuNote>
          )
        }
      />
      <MenuActions>
        {!inView && (
          <MenuAction action="open" onRun={then(() => onPick(baba))}>
            Open
          </MenuAction>
        )}
        <MenuAction action="rename" onRun={() => setRenaming(true)}>
          Rename
        </MenuAction>
        <MenuAction action="new-avatar" onRun={() => void redrawBaba(baba.babaId)}>
          New avatar
        </MenuAction>
        {(isAwake(baba) || baba.updateFailed) && (
          <MenuAction action="restart" onRun={then(() => reloadBaba(baba.babaId))}>
            Restart
          </MenuAction>
        )}
        <MenuAction action="reset" onRun={() => void resetBaba(baba.babaId)}>
          Reset
        </MenuAction>
        {baba.canUndo && (
          <MenuAction action="undo-reset" onRun={() => void undoReset(baba.babaId)}>
            Undo reset
          </MenuAction>
        )}
        {isOpen(baba) && (
          <MenuAction action="sleep" onRun={then(() => closeBaba(baba.babaId))}>
            Put to sleep
          </MenuAction>
        )}
        <MenuAction action="pop-out" onRun={then(() => window.open(baba.url, "_blank", "noopener"))}>
          Pop out
        </MenuAction>
        {skill && (
          <MenuAction action="show-skill" onRun={then(() => navigate(skillPageOf(skill)))}>
            Show skill
          </MenuAction>
        )}
        <MenuActionTwice action="delete" sure="Delete for good?" onRun={then(() => deleteBaba(baba.babaId))}>
          Delete
        </MenuActionTwice>
      </MenuActions>
    </div>
  )
}

/** The menu of a baba of another home. The rest of what can be done to it is done in a tab of its own home. */
export function BabaMenuElsewhere({ baba }: { readonly baba: ApiBabaSummary }) {
  return (
    <div data-slot="baba-menu" data-baba-id={baba.babaId} className="flex flex-col">
      <About baba={baba} />
      <MenuActions>
        <MenuAction action="open" onRun={() => location.assign(new URL(baba.studioUrl, location.href).pathname)}>
          Open
        </MenuAction>
        <MenuAction action="pop-out" onRun={() => window.open(baba.url, "_blank", "noopener")}>
          Pop out
        </MenuAction>
      </MenuActions>
    </div>
  )
}
