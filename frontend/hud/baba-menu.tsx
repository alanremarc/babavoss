// The menu of one baba: who it is, what changed in it last, how an agent addresses it, and everything the person can do to it

import { useState } from "react"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { babaName, babaSubject, changedAt, changeOf, isAwake, isOpen, statusOf } from "../core/babas.ts"
import { timeAgo } from "../core/figures.ts"
import { toolPageOf } from "../core/tool-entry.ts"
import { placeIn } from "../core/studio-routes.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { useStudio } from "../tab/context.ts"
import { BabaNameField } from "./baba-name-field.tsx"
import { MenuAction, MenuActions, MenuActionTwice, MenuAddresses, MenuHead, MenuNote } from "./menu.tsx"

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
  const { closeBaba, deleteBaba, entriesIn, forkBaba, navigate, redrawBaba, reloadBaba, resetBaba, undoBaba } = useStudio()
  const [renaming, setRenaming] = useState(false)
  const tool = entriesIn.get(baba.folder)?.find((entry) => entry.tool === baba.tool)
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const subject = babaSubject(baba)
  const change = changeOf(baba)

  const then = (run: () => unknown) => () => {
    close()
    void run()
  }

  return (
    <div data-slot="baba-menu" data-baba-id={baba.babaId} className="flex flex-col">
      <MenuHead mark={<BabaAvatar baba={baba} muted={!awake} className="h-5" />}>
        {renaming ? (
          <BabaNameField baba={baba} onDone={() => setRenaming(false)} className="-ml-1 h-6 min-w-0 flex-1 px-1" />
        ) : (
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
      {baba.waits && (
        <MenuNote>
          <span className="line-clamp-3 min-w-0" title={baba.waits}>
            <span className="text-warning">Waits.</span> {baba.waits}
          </span>
        </MenuNote>
      )}
      <MenuAddresses address={baba.address} />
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
        <MenuAction action="fork" onRun={then(() => forkBaba(baba))}>
          Fork
        </MenuAction>
        {(isAwake(baba) || baba.waits) && (
          <MenuAction action="restart" onRun={then(() => reloadBaba(baba.babaId))}>
            Restart
          </MenuAction>
        )}
        <MenuAction action="reset" onRun={() => void resetBaba(baba.babaId)}>
          Reset
        </MenuAction>
        {baba.canUndo && (
          <MenuAction action="undo" onRun={() => void undoBaba(baba.babaId)}>
            Undo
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
        {tool && (
          <MenuAction action="show-tool" onRun={then(() => navigate(placeIn(toolPageOf(tool), baba.folder)))}>
            Show tool
          </MenuAction>
        )}
        <MenuActionTwice action="delete" sure="Delete for good?" onRun={then(() => deleteBaba(baba.babaId))}>
          Delete
        </MenuActionTwice>
      </MenuActions>
    </div>
  )
}
