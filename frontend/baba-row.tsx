// One baba in the list on the home page: who it is, what changed last, and when, with a second line only when it needs a word

import { useState } from "react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../sdk/contracts/index.ts"
import { BabaAvatar } from "./baba-avatar.tsx"
import { BabaMenuItems } from "./baba-menu.tsx"
import { BabaNameField } from "./baba-name-field.tsx"
import { babaName, changedAt, changeSentence, isAwake, skillBeside, timeAgo } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { homePath } from "./homes.ts"
import { HIGHLIGHT } from "./list-row.ts"
import { RightClickMenu } from "./right-click-menu.tsx"
import { babaPlace } from "./studio-routes.ts"

/** Name, last change, and time stand in columns; on a narrow page the change moves under the name. */
const GRID =
  "grid min-h-7 w-full cursor-pointer grid-cols-[1.125rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[5px] px-2 text-left text-body outline-none max-sm:py-1.5 sm:grid-cols-[1.125rem_minmax(0,4fr)_minmax(0,5fr)_4.5rem]"

function stateOf(baba: ApiBabaSummary): string {
  if (baba.runsElsewhere) {
    return "Awake in another host"
  }

  return !isAwake(baba) ? "Asleep" : baba.runtime === "headless" ? "Awake, without a tab" : "Awake"
}

export function BabaRow({
  baba,
  highlighted,
  now,
}: {
  readonly baba: ApiBabaSummary
  readonly highlighted: boolean
  readonly now: number
}) {
  const { closingIds, home, loadingIds, openBaba, pendingIds, reloadBaba, unreadIds } = useStudio()
  const [renaming, setRenaming] = useState(false)
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const busy = pendingIds.has(baba.babaId) || closingIds.has(baba.babaId)
  const retrying = loadingIds.has(baba.babaId)
  const name = babaName(baba)
  const skill = skillBeside(baba)
  const at = changedAt(baba)
  const change = baba.change ? changeSentence(baba.change) : baba.gen === 0 ? "Nothing changed yet" : ""

  return (
    <RightClickMenu
      menu={<BabaMenuItems baba={baba} onRename={() => setRenaming(true)} />}
      side="bottom"
      sideOffset={2}
      atPointer
      disabled={busy}
      id={`option-${baba.babaId}`}
      role="option"
      aria-selected={highlighted}
      data-option={baba.babaId}
      data-slot="baba-row"
      data-state={awake ? "awake" : "asleep"}
      className={cn("relative rounded-[5px] data-menu-open:bg-foreground/[0.07]", highlighted && HIGHLIGHT, busy && "baba-shimmer")}
    >
      <a
        href={homePath(home.slug, babaPlace(baba.babaId))}
        tabIndex={-1}
        data-run=""
        aria-label={`${name}, ${baba.skill}, ${stateOf(baba)}. ${change}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
            return
          }
          e.preventDefault()
          if (!renaming) {
            void openBaba(baba.skill, baba.babaId)
          }
        }}
        className={GRID}
      >
        <span className="relative" title={stateOf(baba)}>
          <BabaAvatar babaId={baba.babaId} muted={!awake} className="size-4.5" />
          {awake && (
            <span aria-hidden className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-success ring-2 ring-background" />
          )}
        </span>
        <span className="flex min-w-0 items-baseline gap-2">
          {renaming ? (
            <BabaNameField baba={baba} onDone={() => setRenaming(false)} className="-ml-1 h-5 flex-1 px-1" />
          ) : (
            <span className={cn("truncate", awake ? "font-medium text-foreground" : "text-foreground/75")}>{name}</span>
          )}
          {skill && <span className="max-w-28 shrink-0 truncate text-meta text-subtle-foreground">{skill}</span>}
        </span>
        <span
          title={change}
          className={cn(
            "truncate text-meta max-sm:col-start-2 max-sm:row-start-2",
            unreadIds.has(baba.babaId) ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {change}
        </span>
        <time
          dateTime={at}
          title={new Date(at).toLocaleString()}
          className="text-right text-meta text-subtle-foreground tabular-nums max-sm:col-start-3 max-sm:row-start-1"
        >
          {timeAgo(at, now)}
        </time>
      </a>
      {(baba.updateFailed || baba.runsElsewhere) && (
        <p className="flex min-w-0 items-baseline gap-2 pr-2 pb-1.5 pl-9 text-meta max-sm:-mt-1">
          {baba.updateFailed ? (
            <>
              <span className="min-w-0 truncate text-muted-foreground" title={baba.updateFailed}>
                <span className="text-warning">Runs its old code.</span> {baba.updateFailed}
              </span>
              <button
                type="button"
                data-action="retry-update"
                disabled={retrying}
                onClick={() => void reloadBaba(baba.babaId)}
                className="shrink-0 cursor-pointer rounded-[3px] text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground"
              >
                {retrying ? "Trying again" : "Try again"}
              </button>
            </>
          ) : (
            <span className="truncate text-muted-foreground">Another host runs it now</span>
          )}
        </p>
      )}
    </RightClickMenu>
  )
}
