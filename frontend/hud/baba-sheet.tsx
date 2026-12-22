// The sheet of one baba: who it is, what changed in it last, and everything the person can do to it

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { BabaNameField } from "../baba-name-field.tsx"
import { babaName, babaSubject, changedAt, isAwake, isOpen, timeAgo } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { isStepKey, stepOption } from "../list-row.ts"
import { skillPageOf } from "../skill-entry.ts"
import { RING } from "../skills/parts.tsx"
import { skillPlace } from "../studio-routes.ts"
import { changeOf, stateOf } from "./baba-row.tsx"
import { Head, SHEET_ROW, SHEET_ROW_HOVER, Tool, TwiceButton } from "./parts.tsx"

const ACTION = cn(SHEET_ROW, SHEET_ROW_HOVER, RING, "focus-visible:ring-inset")

function Action({ action, onRun, children }: { readonly action: string; readonly onRun: () => void; readonly children: ReactNode }) {
  return (
    <button type="button" data-action={action} onClick={onRun} className={ACTION}>
      {children}
    </button>
  )
}

export function BabaSheet({
  baba,
  inView,
  onPick,
  onLeft,
}: {
  readonly baba: ApiBabaSummary
  /** This tab shows the baba now, under the sheet. */
  readonly inView: boolean
  readonly onPick: (baba: ApiBabaSummary) => void
  /** The baba fell asleep or is gone, so its sheet has nothing more to offer. */
  readonly onLeft: () => void
}) {
  const { closeBaba, deleteBaba, loadingIds, navigate, notify, redrawBaba, reloadBaba, resetBaba, skillEntries, undoReset } = useStudio()
  const [renaming, setRenaming] = useState(false)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const skill = skillEntries.find((entry) => entry.skill === baba.skill)
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const subject = babaSubject(baba)
  const change = changeOf(baba)
  const retrying = loadingIds.has(baba.babaId)

  // Opened over a baba, the focus is still in its frame, where this sheet would not hear the keys.
  useEffect(() => {
    gridRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true })
  }, [baba.babaId])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!isStepKey(e.key) || e.metaKey || e.ctrlKey || e.altKey) {
      return
    }
    const buttons = [...(gridRef.current?.querySelectorAll<HTMLElement>("button") ?? [])]
    const spots = buttons.map((el) => {
      const { left, top } = el.getBoundingClientRect()

      return { x: left, y: top }
    })
    const next = buttons[stepOption(spots, buttons.indexOf(document.activeElement as HTMLElement), e.key)]
    if (next) {
      e.preventDefault()
      next.focus()
    }
  }

  const leave = (end: (babaId: string) => Promise<void>) => {
    void end(baba.babaId).then(() => !inView && onLeft())
  }

  return (
    <>
      <Head
        mark={<BabaAvatar baba={baba} muted={!awake} className="h-5" />}
        tools={
          skill?.hasBlueprint && (
            <Tool action="skill-audit" onClick={() => navigate(skillPlace(baba.skill, "/audit"))}>
              Audit
            </Tool>
          )
        }
      >
        {renaming ? (
          <BabaNameField baba={baba} onDone={() => setRenaming(false)} className="-ml-1 h-6 min-w-0 flex-1 px-1" />
        ) : (
          <>
            <span className="max-w-[60%] shrink-0 truncate font-semibold">{babaName(baba)}</span>
            {subject && <span className="min-w-0 truncate text-muted-foreground">{subject}</span>}
          </>
        )}
      </Head>

      <div data-slot="baba-sheet" data-baba-id={baba.babaId} className="min-h-0 overflow-y-auto">
        <p className="flex items-baseline gap-3 px-3 pb-2 text-meta text-muted-foreground">
          <span className="min-w-0 flex-1 truncate" title={change}>
            {[change, timeAgo(changedAt(baba))].filter(Boolean).join(", ")}
          </span>
          <span className="shrink-0 text-subtle-foreground">{stateOf(baba)}</span>
        </p>
        {baba.updateFailed && (
          <p className="flex min-w-0 items-baseline gap-2 px-3 pb-2 text-meta">
            <span className="min-w-0 truncate text-muted-foreground" title={baba.updateFailed}>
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
          </p>
        )}

        <div ref={gridRef} role="group" aria-label="What you can do" onKeyDown={onKeyDown} className="grid grid-cols-2 px-1.5 pb-2">
          {!inView && (
            <Action action="open" onRun={() => onPick(baba)}>
              Open
            </Action>
          )}
          <Action action="rename" onRun={() => setRenaming(true)}>
            Rename
          </Action>
          <Action action="new-avatar" onRun={() => void redrawBaba(baba.babaId)}>
            New avatar
          </Action>
          {(isAwake(baba) || baba.updateFailed) && (
            <Action action="restart" onRun={() => void reloadBaba(baba.babaId)}>
              Restart
            </Action>
          )}
          <Action action="reset" onRun={() => void resetBaba(baba.babaId)}>
            Reset
          </Action>
          {baba.canUndo && (
            <Action action="undo-reset" onRun={() => void undoReset(baba.babaId)}>
              Undo reset
            </Action>
          )}
          {isOpen(baba) && (
            <Action action="sleep" onRun={() => leave(closeBaba)}>
              Put to sleep
            </Action>
          )}
          <TwiceButton action="delete" sure="Delete for good?" onRun={() => leave(deleteBaba)} className={ACTION}>
            Delete
          </TwiceButton>
          <Action
            action="copy-id"
            onRun={() => {
              void navigator.clipboard?.writeText(baba.babaId)
              notify(`Copied ${baba.babaId}`)
            }}
          >
            Copy id
          </Action>
          <Action action="pop-out" onRun={() => window.open(baba.url, "_blank", "noopener")}>
            Pop out
          </Action>
          {skill && (
            <Action action="show-skill" onRun={() => navigate(skillPageOf(skill))}>
              Show skill
            </Action>
          )}
        </div>
      </div>
    </>
  )
}
