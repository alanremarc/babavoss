// One baba in the sheet of its home: its face, when it changed last, and what is true of it only now

import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { babaAbout, babaHint, babaName, changedAt, changeOf, isAwake, statusOf } from "../core/babas.ts"
import { timeAgo } from "../core/figures.ts"
import { homePath } from "../core/homes.ts"
import { isModified } from "../core/keys.ts"
import { babaPlace } from "../core/studio-routes.ts"
import { BabaAvatar } from "../parts/baba-face.tsx"
import { useStudio } from "../tab/context.ts"
import { BabaMenu } from "./baba-menu.tsx"
import { Menu, MenuDots } from "./menu.tsx"
import { RetryUpdate } from "./retry-update.tsx"
import { HIGHLIGHT, SHEET_ROW } from "./sheet.tsx"

export function BabaRow({
  baba,
  highlighted,
  inView,
  now,
  onPick,
}: {
  readonly baba: ApiBabaSummary
  readonly highlighted: boolean
  /** This tab shows the baba now, under the sheet. */
  readonly inView: boolean
  readonly now: number
  readonly onPick: (baba: ApiBabaSummary) => void
}) {
  const { closingIds, home, pendingIds, unreadIds } = useStudio()
  const awake = isAwake(baba) || Boolean(baba.runsElsewhere)
  const busy = pendingIds.has(baba.babaId) || closingIds.has(baba.babaId)
  const about = babaAbout(baba)
  const at = changedAt(baba)

  return (
    <Menu
      menu={(close) => <BabaMenu baba={baba} inView={inView} onPick={onPick} close={close} />}
      id={`option-${baba.babaId}`}
      role="option"
      aria-selected={highlighted}
      aria-busy={busy || undefined}
      aria-current={inView || undefined}
      data-option={baba.babaId}
      data-slot="baba-row"
      data-state={awake ? "awake" : "asleep"}
      className={cn("group/row relative rounded-[7px] data-menu-open:bg-foreground/[0.07]", highlighted && HIGHLIGHT, busy && "baba-shimmer")}
    >
      <div className="flex items-center">
        <a
          href={homePath(home.slug, babaPlace(baba.babaId))}
          tabIndex={-1}
          data-run=""
          aria-label={`${babaName(baba)}, ${about}, ${statusOf(baba)}. ${changeOf(baba)}`}
          title={babaHint(baba)}
          onClick={(e) => {
            if (isModified(e)) {
              return
            }
            e.preventDefault()
            onPick(baba)
          }}
          className={SHEET_ROW}
        >
          <BabaAvatar baba={baba} muted={!awake} className="h-5" />
          <span className={cn("min-w-0 truncate", awake ? "text-foreground" : "text-muted-foreground")}>{about}</span>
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
        <MenuDots
          label={`${babaName(baba)}: its address, rename, reset, delete and more`}
          className={cn("opacity-0 group-hover/row:opacity-100 group-data-menu-open/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100", highlighted && "opacity-100")}
        />
      </div>
      {(baba.updateFailed || baba.runsElsewhere) && (
        <p className="flex min-w-0 items-baseline gap-2 pr-2 pb-1.5 pl-[3.625rem] text-meta">
          {baba.updateFailed ? (
            <>
              <span className="min-w-0 truncate text-muted-foreground" title={baba.updateFailed}>
                <span className="text-warning">Runs its old code.</span> {baba.updateFailed}
              </span>
              <RetryUpdate babaId={baba.babaId} />
            </>
          ) : (
            <span className="truncate text-muted-foreground">Another voss runs it now</span>
          )}
        </p>
      )}
    </Menu>
  )
}
