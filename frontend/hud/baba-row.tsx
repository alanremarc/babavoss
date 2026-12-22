// One baba in the sheet of its home: its pill, who it is, what it is about, and when it changed last

import { EllipsisIcon } from "lucide-react"
import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { BabaAvatar } from "../baba-avatar.tsx"
import { babaLabel, babaName, babaSubject, changedAt, changeSentence, isAwake, timeAgo } from "../babas.ts"
import { useStudio } from "../context.tsx"
import { homePath } from "../homes.ts"
import { HIGHLIGHT } from "../list-row.ts"
import { RING } from "../skills/parts.tsx"
import { babaPlace } from "../studio-routes.ts"
import { SHEET_ROW } from "./parts.tsx"

/** The state of a baba in a word or two. */
export function stateOf(baba: ApiBabaSummary): string {
  if (baba.runsElsewhere) {
    return "Awake in another voss"
  }

  return !isAwake(baba) ? "Asleep" : baba.runtime === "headless" ? "Awake, in no tab" : "Awake"
}

/** What changed in a baba last, in words. */
export function changeOf(baba: ApiBabaSummary): string {
  return baba.change ? changeSentence(baba.change) : baba.gen === 0 ? "Nothing changed yet" : ""
}

export function BabaRow({
  baba,
  highlighted,
  inView,
  now,
  onPick,
  onActions,
}: {
  readonly baba: ApiBabaSummary
  readonly highlighted: boolean
  /** This tab shows the baba now, under the sheet. */
  readonly inView: boolean
  readonly now: number
  readonly onPick: (baba: ApiBabaSummary) => void
  /** Opens the baba's own sheet. */
  readonly onActions: (babaId: string) => void
}) {
  const { closingIds, home, loadingIds, pendingIds, reloadBaba, unreadIds } = useStudio()
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const busy = pendingIds.has(baba.babaId) || closingIds.has(baba.babaId)
  const retrying = loadingIds.has(baba.babaId)
  const name = babaName(baba)
  const subject = babaSubject(baba)
  const at = changedAt(baba)
  const change = changeOf(baba)

  return (
    <div
      id={`option-${baba.babaId}`}
      role="option"
      aria-selected={highlighted}
      aria-busy={busy || undefined}
      aria-current={inView || undefined}
      data-option={baba.babaId}
      data-slot="baba-row"
      data-state={awake ? "awake" : "asleep"}
      className={cn("group/row relative rounded-[7px]", highlighted && HIGHLIGHT, busy && "baba-shimmer")}
    >
      <div className="flex items-center">
        <a
          href={homePath(home.slug, babaPlace(baba.babaId))}
          tabIndex={-1}
          data-run=""
          aria-label={`${babaLabel(baba)}, ${baba.skill}, ${stateOf(baba)}. ${change}`}
          title={[change, `${baba.skill} · ${stateOf(baba)}`].filter(Boolean).join("\n")}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
              return
            }
            e.preventDefault()
            onPick(baba)
          }}
          className={SHEET_ROW}
        >
          <BabaAvatar baba={baba} muted={!awake} className="h-5" />
          <span className={cn("max-w-[55%] shrink-0 truncate font-medium", awake ? "text-foreground" : "text-muted-foreground")}>{name}</span>
          {subject && <span className="min-w-0 truncate text-muted-foreground">{subject}</span>}
          <span className="flex-1" />
          {unreadIds.has(baba.babaId) && <span aria-label="Changed since you saw it" className="size-1.5 shrink-0 rounded-full bg-primary" />}
          {inView ? (
            <span className="shrink-0 text-meta text-subtle-foreground">in view</span>
          ) : (
            <time dateTime={at} className="shrink-0 text-meta text-subtle-foreground tabular-nums">
              {timeAgo(at, now)}
            </time>
          )}
        </a>
        <button
          type="button"
          tabIndex={-1}
          data-actions=""
          aria-label={`${name}: rename, reset, delete and more`}
          title="Its own sheet (→)"
          onClick={() => onActions(baba.babaId)}
          className={cn(
            "grid size-8 shrink-0 cursor-pointer place-items-center rounded-[7px] text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100",
            highlighted && "opacity-100",
            RING,
          )}
        >
          <EllipsisIcon className="size-3.5" aria-hidden />
        </button>
      </div>
      {(baba.updateFailed || baba.runsElsewhere) && (
        <p className="flex min-w-0 items-baseline gap-2 pr-2 pb-1.5 pl-[3.625rem] text-meta">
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
            <span className="truncate text-muted-foreground">Another voss runs it now</span>
          )}
        </p>
      )}
    </div>
  )
}
