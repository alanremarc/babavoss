// Everything that happened, newest first: which baba, who did what, and when, with trouble marked

import { useMemo, useState } from "react"
import { cn, Input, Segmented } from "babavoss/ui"
import type { AuditEvent, DiagnosticThresholds } from "../sdk/contracts/index.ts"
import { type AuditFilter, type AuditLine, filterLines, lineOf, linesByDay, type Severity } from "./audit-record.ts"
import { BabaAvatar } from "./baba-avatar.tsx"
import { babaName } from "./babas.ts"
import { useStudio } from "./context.tsx"
import { Heading } from "./section.tsx"
import { RING } from "./skills/parts.tsx"

const PAGE = 80

export const SEVERITY_TEXT: Readonly<Record<Severity, string>> = { error: "text-destructive", warn: "text-warning" }

/** The columns of the baba list on the home page. */
const GRID =
  "grid min-h-7 w-full grid-cols-[1.125rem_minmax(0,1fr)_auto] items-center gap-x-2.5 rounded-[5px] px-2 text-left text-body max-sm:py-1.5 sm:grid-cols-[1.125rem_minmax(0,1fr)_minmax(0,3fr)_auto]"

function clock(at: string): string {
  const date = new Date(at)

  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString("en", { hour12: false, hour: "2-digit", minute: "2-digit" })
}

function EventRow({ line, name, onOpen }: { readonly line: AuditLine; readonly name: string; readonly onOpen?: () => void }) {
  const Tag = onOpen ? "button" : "div"

  return (
    <Tag
      {...(onOpen ? { type: "button" as const, onClick: onOpen } : {})}
      data-slot="audit-event"
      title={[line.text, line.detail].filter(Boolean).join("\n")}
      className={cn(GRID, onOpen && cn("cursor-pointer hover:bg-foreground/[0.07]", RING))}
    >
      <BabaAvatar babaId={line.babaId} className="size-4.5" />
      <span className="truncate text-foreground/90">{name}</span>
      <span className="flex min-w-0 items-baseline gap-2 text-meta max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2">
        <span className="min-w-0 truncate text-muted-foreground">
          <span className="text-foreground/90">{line.text}</span>
          {line.detail && <span> {line.detail}</span>}
        </span>
        {line.count > 1 && <span className="shrink-0 text-subtle-foreground tabular-nums">×{line.count}</span>}
        {line.trouble && (
          <span className={cn("ml-auto shrink-0 font-medium", SEVERITY_TEXT[line.trouble.severity])}>{line.trouble.text}</span>
        )}
      </span>
      <time
        dateTime={line.at}
        title={new Date(line.at).toLocaleString()}
        className="w-9 text-right text-meta text-subtle-foreground tabular-nums max-sm:col-start-3 max-sm:row-start-1"
      >
        {clock(line.at)}
      </time>
    </Tag>
  )
}

export function AuditEvents({
  events,
  limits,
  recording,
}: {
  readonly events: readonly AuditEvent[]
  readonly limits: DiagnosticThresholds
  readonly recording: boolean
}) {
  const { babas, openBaba } = useStudio()
  const [filter, setFilter] = useState<AuditFilter>("all")
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState(PAGE)

  const lines = useMemo(() => events.map((ev) => lineOf(ev, limits)), [events, limits])
  const names = useMemo(() => new Map(babas.map((baba) => [baba.babaId, babaName(baba)])), [babas])
  const days = useMemo(
    () => linesByDay(filterLines(lines, filter, query, (id) => names.get(id) ?? "")),
    [filter, lines, names, query],
  )
  const total = days.reduce((sum, day) => sum + day.lines.length, 0)

  let left = shown
  const page = days.flatMap((day) => {
    const cut = day.lines.slice(0, Math.max(0, left))
    left -= cut.length

    return cut.length > 0 ? [{ label: day.label, lines: cut }] : []
  })

  return (
    <section aria-label="Events" className="flex flex-col">
      <Heading title="Events" count={events.length}>
        {events.length > 0 && (
          <>
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setShown(PAGE)
              }}
              aria-label="Find an event"
              placeholder="Find"
              spellCheck={false}
              className="h-6 w-32 text-meta md:text-meta"
            />
            <Segmented
              label="Which events"
              size="xs"
              value={filter}
              options={[
                { value: "all", label: "All" },
                { value: "changes", label: "Changes" },
                { value: "trouble", label: "Trouble" },
              ]}
              onChange={(next) => {
                setFilter(next)
                setShown(PAGE)
              }}
            />
          </>
        )}
      </Heading>

      {total === 0 && (
        <p className="flex min-h-7 items-center px-2 text-body text-muted-foreground">
          {events.length > 0 ? "No event matches" : recording ? "Nothing happened yet" : "Nothing was recorded"}
        </p>
      )}
      {page.map((day) => (
        <div key={day.label} className="flex flex-col">
          <h3 className="flex h-7 items-end px-2 pb-1 text-meta text-subtle-foreground">{day.label}</h3>
          {day.lines.map((line, i) => {
            const known = names.get(line.babaId)

            return (
              <EventRow
                key={`${line.at}-${i}`}
                line={line}
                name={known ?? line.skill}
                {...(known ? { onOpen: () => void openBaba(line.skill, line.babaId) } : {})}
              />
            )
          })}
        </div>
      ))}
      {total > shown && (
        <button
          type="button"
          onClick={() => setShown((cur) => cur + PAGE * 3)}
          className={cn(
            "mt-1 flex h-7 cursor-pointer items-center rounded-[5px] pr-2 pl-9 text-body text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground",
            RING,
          )}
        >
          {total - shown} more
        </button>
      )}
    </section>
  )
}
