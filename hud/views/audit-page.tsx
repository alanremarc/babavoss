// The audit page: the log of events, and the friction journal that agents write

import { useEffect, useMemo, useState } from "react"
import { ChevronDownIcon } from "lucide-react"
import type { AuditEvent, JournalEntry } from "../contracts/index.ts"
import { EVENT_TABS, formatEvent, formatJournalEntry, toEventFilter, toJournalFilter } from "../core/audit.ts"
import type { AuditBadge, EventTab, Tone } from "../core/audit.ts"
import { clockTime, timeAgo } from "../core/format.ts"
import type { HudRoute } from "../core/routes.ts"
import { Badge } from "../ui/badge.tsx"
import { Button } from "../ui/button.tsx"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover.tsx"
import { Segmented } from "../ui/segmented.tsx"
import { Switch } from "../ui/switch.tsx"
import { useHud } from "./context.ts"
import { PageShell } from "./page-shell.tsx"
import { useAuditEvents } from "./use-audit-events.ts"
import { useNow } from "./use-now.ts"

type AuditRoute = Extract<HudRoute, { kind: "audit" }>

const TAB_LABELS: Readonly<Record<EventTab, string>> = {
  all: "All",
  call: "Calls",
  act: "Acts",
  view: "Views",
  vm: "VM",
}
const BADGE_VARIANT = { neutral: "secondary", warning: "warning", error: "destructive" } as const satisfies Record<
  Tone,
  string
>

function Badges({ badges }: { readonly badges: readonly AuditBadge[] }) {
  return badges.map(({ text, tone }) => (
    <Badge key={text} variant={BADGE_VARIANT[tone]}>
      {text}
    </Badge>
  ))
}

/** Radix wants a value for every item, so "any" stands for no filter. A session id or a skill is a slug and never empty. */
const ANY = ""

function FilterMenu({
  label,
  value,
  options,
  onChange,
}: {
  readonly label: string
  readonly value: string | undefined
  readonly options: ReadonlyMap<string, string>
  readonly onChange: (value: string | undefined) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" aria-label={`Filter by ${label.toLowerCase()}`}>
          <span className="max-w-40 truncate">
            {value ? (options.get(value) ?? value) : `Any ${label.toLowerCase()}`}
          </span>
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80">
        <DropdownMenuRadioGroup value={value ?? ANY} onValueChange={(next) => onChange(next || undefined)}>
          <DropdownMenuRadioItem value={ANY}>Any {label.toLowerCase()}</DropdownMenuRadioItem>
          {[...options].map(([key, name]) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function EventRow({ event, now }: { readonly event: AuditEvent; readonly now: number }) {
  const line = formatEvent(event)
  const who = event.sessionName || event.sessionId || event.skill || ""

  return (
    <Popover>
      <PopoverTrigger
        data-slot="audit-event"
        className="grid min-h-7 w-full cursor-pointer grid-cols-[2.5rem_6rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-md px-2 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring data-open:bg-muted"
      >
        <span className="text-xs text-subtle-foreground">{line.kind}</span>
        <span className="truncate text-muted-foreground">{who}</span>
        <span className="flex min-w-0 items-center gap-2">
          <span className="max-w-[60%] shrink-0 truncate font-medium">{line.title}</span>
          <Badges badges={line.badges} />
          <span className="truncate text-xs text-muted-foreground">{line.detail}</span>
        </span>
        <time dateTime={event.ts} className="text-right text-xs text-subtle-foreground tabular-nums">
          {clockTime(event.ts, now)}
        </time>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 max-w-[calc(100vw-1rem)] gap-2 p-3">
        <p className="flex flex-wrap items-center gap-2 font-medium break-all">
          {line.title} <Badges badges={line.badges} />
        </p>
        {line.detail && (
          <p className="max-h-60 overflow-y-auto font-mono text-xs break-words whitespace-pre-wrap">{line.detail}</p>
        )}
        <p className="text-xs text-muted-foreground">{[who, event.skill, ...line.meta].filter(Boolean).join(" · ")}</p>
        <p className="text-xs text-subtle-foreground">{new Date(event.ts).toLocaleString()}</p>
      </PopoverContent>
    </Popover>
  )
}

function EventList({ route }: { readonly route: AuditRoute }) {
  const { sessionId, skill } = route
  const [tab, setTab] = useState<EventTab>("all")
  const [unnamedOnly, setUnnamedOnly] = useState(false)
  const now = useNow()
  const filter = useMemo(
    () => toEventFilter({ tab, unnamedOnly, ...(sessionId ? { sessionId } : {}), ...(skill ? { skill } : {}) }),
    [sessionId, skill, tab, unnamedOnly]
  )
  const { events, hasMore, loadMore } = useAuditEvents(filter)

  return (
    <section aria-label="Events" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Kind of event"
          size="xs"
          value={unnamedOnly ? "call" : tab}
          options={EVENT_TABS.map((value) => ({ value, label: TAB_LABELS[value] }))}
          onChange={(next) => {
            setTab(next)
            setUnnamedOnly(false)
          }}
        />
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <Switch checked={unnamedOnly} onCheckedChange={setUnnamedOnly} />
          Unnamed calls only
        </label>
      </div>
      <div className="flex flex-col">
        {events?.map((event) => (
          <EventRow key={event.id} event={event} now={now} />
        ))}
        {events?.length === 0 && <p className="px-2 py-1.5 text-muted-foreground">No events here</p>}
      </div>
      {hasMore && (
        <Button variant="ghost" size="sm" className="self-start" onClick={loadMore}>
          Earlier events
        </Button>
      )}
    </section>
  )
}

function Journal({ route }: { readonly route: AuditRoute }) {
  const { sessionId, skill } = route
  const { attempt, client, data } = useHud()
  const [entries, setEntries] = useState<readonly JournalEntry[] | null>(null)
  const now = useNow()

  useEffect(() => {
    let isCurrent = true
    void attempt(async () => {
      const answer = await client.journals(
        toJournalFilter({ ...(sessionId ? { sessionId } : {}), ...(skill ? { skill } : {}) })
      )
      if (isCurrent) setEntries(answer.entries)
    })

    return () => {
      isCurrent = false
    }
  }, [attempt, client, data.auditVersion, sessionId, skill])

  return (
    <section aria-label="Friction journal" className="flex flex-col gap-3 px-2">
      {entries?.map((entry) => {
        const line = formatJournalEntry(
          entry,
          data.sessions?.find((session) => session.sessionId === entry.sessionId)?.name
        )

        return (
          <article key={entry.id} className="flex flex-col gap-0.5">
            <p
              className={
                entry.stale
                  ? "text-sm/relaxed whitespace-pre-wrap text-muted-foreground"
                  : "text-sm/relaxed whitespace-pre-wrap"
              }
            >
              {line.text}
            </p>
            <p className="flex flex-wrap items-center gap-2 text-xs text-subtle-foreground">
              <time dateTime={entry.ts} title={new Date(entry.ts).toLocaleString()}>
                {timeAgo(entry.ts, now)}
              </time>
              {line.about}
              <Badges badges={line.badges} />
            </p>
          </article>
        )
      })}
      {entries?.length === 0 && <p className="text-muted-foreground">Agents have written nothing here yet</p>}
    </section>
  )
}

export function AuditPage({ route }: { readonly route: AuditRoute }) {
  const { data, navigate } = useHud()
  const [part, setPart] = useState<"events" | "journal">("events")
  const { lookUpSkills } = data
  const sessions = data.sessions ?? []
  const sessionNames = new Map(sessions.map((session) => [session.sessionId, session.name]))
  const skillNames = new Set([
    ...sessions.map((session) => session.skill),
    ...[...data.skillsIn.values()].flat().map((skill) => skill.name),
  ])

  useEffect(() => lookUpSkills([""]), [lookUpSkills])

  const filterBy = (change: { readonly sessionId?: string | undefined; readonly skill?: string | undefined }) => {
    const { sessionId, skill } = { ...route, ...change }
    navigate({ kind: "audit", ...(sessionId ? { sessionId } : {}), ...(skill ? { skill } : {}) }, { replace: true })
  }

  return (
    <PageShell>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-lg font-semibold">Audit</h1>
        <Segmented
          label="Part"
          value={part}
          options={[
            { value: "events", label: "Events" },
            { value: "journal", label: "Friction journal" },
          ]}
          onChange={setPart}
        />
        <FilterMenu
          label="Session"
          value={route.sessionId}
          options={sessionNames}
          onChange={(sessionId) => filterBy({ sessionId })}
        />
        <FilterMenu
          label="Skill"
          value={route.skill}
          options={new Map([...skillNames].sort().map((name) => [name, name]))}
          onChange={(skill) => filterBy({ skill })}
        />
      </div>
      {part === "events" ? <EventList route={route} /> : <Journal route={route} />}
    </PageShell>
  )
}
