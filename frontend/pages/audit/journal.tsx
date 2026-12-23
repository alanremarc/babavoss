// What agents wrote down about the babas they used, newest first

import { useState } from "react"
import { cn } from "babavoss/ui"
import type { JournalEntry } from "../../../sdk/contracts/index.ts"
import { babaName } from "../../core/babas.ts"
import { timeAgo } from "../../core/figures.ts"
import { Heading } from "../../parts/heading.tsx"
import { useStudio } from "../../tab/context.ts"
import { MoreButton } from "./more-button.tsx"

const SHOWN = 4

/** The agents' own words: the one place here where text is the data. */
export function Journal({ entries, showSkill }: { readonly entries: readonly JournalEntry[]; readonly showSkill: boolean }) {
  const { babas } = useStudio()
  const [whole, setWhole] = useState(false)
  const newestFirst = [...entries].reverse()
  const shown = whole ? newestFirst : newestFirst.slice(0, SHOWN)

  return (
    <section aria-label="Journal" className="flex flex-col">
      <Heading title="Journal" count={entries.length} />
      <div className="flex flex-col gap-2.5 px-2 py-1">
        {shown.map((entry) => {
          const baba = babas.find((b) => b.babaId === entry.babaId)
          const about = [baba ? babaName(baba) : null, showSkill || !baba ? entry.skill : null].filter(Boolean)

          return (
            <div key={entry.ts + entry.text} className="flex flex-col gap-0.5">
              <p className={cn("text-body/relaxed text-pretty", entry.stale ? "text-muted-foreground" : "text-foreground")}>{entry.text}</p>
              <p className="flex flex-wrap gap-x-2 text-meta text-subtle-foreground">
                <time dateTime={entry.ts} title={new Date(entry.ts).toLocaleString()}>
                  {timeAgo(entry.ts)}
                </time>
                <span>{[...new Set(about)].join(" · ")}</span>
                {entry.after && (
                  <span title={entry.after.reason}>
                    after {entry.after.target.replace(/^host\./, "")} {entry.after.outcome}
                  </span>
                )}
                {entry.stale && <span>before the last build</span>}
              </p>
            </div>
          )
        })}
      </div>
      {entries.length > SHOWN && (
        <MoreButton whole={whole} more={`${entries.length - SHOWN} earlier`} onChange={setWhole} />
      )}
    </section>
  )
}
