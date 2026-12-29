// One row of days carries the chart, the instruction changes and every problem, so cause and effect line up.
import { useEffect, useRef, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import { X } from "lucide-react"
import {
  Button,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Hint,
  cn,
  day,
  exactly,
  lasting,
  update,
  useScrollFade,
  when,
} from "@voss/baba"
import { versions } from "./calls.ts"
import type { Call, Problem } from "./calls.ts"
import { ticks, total } from "./timeline.ts"
import type { Day, Row } from "./timeline.ts"
import { caller, reasons } from "./wording.ts"

export const metrics = ["failed", "time", "resets", "notes"] as const
export type Metric = (typeof metrics)[number]
export type Note = { id: string; at: string; thread: string; title: string; text: string; closed: boolean }
export type Change = { hash: string; day: string; title: string }

// The name, the days and the counts keep their columns from the chart down to the last problem.
const columns = "grid grid-cols-[13.5rem_minmax(0,1fr)_7rem] max-sm:grid-cols-[8.5rem_minmax(0,1fr)_2.5rem]"
const row = "h-7 w-full items-center rounded-full px-2.5 pointer-coarse:h-10"
const small = window.matchMedia("(max-width: 639px)")
function useSmall() {
  return useSyncExternalStore(
    (changed) => {
      small.addEventListener("change", changed)
      return () => small.removeEventListener("change", changed)
    },
    () => small.matches
  )
}
const noon = (day: string) => day + "T12:00:00"
const hours = (minutes: number) =>
  minutes >= 60 ? (minutes / 60).toFixed(minutes < 600 ? 1 : 0) + " h" : Math.round(minutes) + " min"
const share = (part: number, whole: number) => (whole ? ((part / whole) * 100).toFixed(1) + "%" : "–")
const names: Record<Metric, string> = {
  failed: "Failed calls",
  time: "Command time",
  resets: "Context resets",
  notes: "Notes",
}
const shown = (metric: Metric, value: number) => (metric === "time" ? hours(value) : value.toLocaleString())

export function measure(metric: Metric, days: readonly Day[], notes: readonly number[]) {
  if (metric === "failed") return days.map((d) => d.failed)
  if (metric === "time") return days.map((d) => d.seconds / 60)
  if (metric === "resets") return days.map((d) => d.compactions)
  return [...notes]
}

function Metrics({ days, notes, metric }: { days: readonly Day[]; notes: readonly number[]; metric: Metric }) {
  return (
    <div
      role="group"
      aria-label="Measure"
      className="grid content-start gap-px pr-4 max-sm:grid-cols-2 max-sm:pr-0 max-sm:pb-3"
    >
      {metrics.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === metric}
          className="flex h-9 items-center justify-between rounded-full px-2.5 whitespace-nowrap text-muted-foreground hover:bg-muted aria-pressed:bg-accent aria-pressed:text-foreground pointer-coarse:h-10"
          onClick={() => update({ metric: name === "failed" ? null : name }, true)}
        >
          {names[name]}
          <span className="text-base font-semibold text-foreground tabular-nums">
            {shown(name, total(measure(name, days, notes)))}
          </span>
        </button>
      ))}
    </div>
  )
}

function Timeline({
  days,
  notes,
  metric,
  selected,
}: {
  days: readonly Day[]
  notes: readonly number[]
  metric: Metric
  selected?: Row
}) {
  const values = measure(metric, days, notes)
  const steps = ticks(Math.max(1, ...values), metric === "time")
  // Only agent problems are part of the failed calls. Voss counts its own calls apart.
  const part = metric === "failed" && selected?.agent && selected.key !== "stopped" ? selected : undefined
  const data = days.map((d, i) => ({ ...d, part: part?.days[i] ?? 0, rest: values[i]! - (part?.days[i] ?? 0) }))
  const narrow = useSmall()
  const every = Math.ceil(days.length / (narrow ? 5 : 8))
  return (
    <ChartContainer
      id="timeline"
      role="img"
      aria-label={names[metric] + " per day"}
      config={{ part: { color: "var(--chart-1)" }, rest: { color: "var(--chart-1)" } }}
      className="col-span-2 h-48 max-sm:col-span-3 max-sm:h-40"
    >
      <BarChart
        accessibilityLayer
        data={data}
        margin={{ top: 8, right: narrow ? 12 : 0, bottom: 0, left: 0 }}
        barCategoryGap="16%"
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          height={24}
          tickMargin={6}
          interval={0}
          tickFormatter={(value: string, i: number) => ((days.length - 1 - i) % every ? "" : day(noon(value)))}
        />
        <YAxis
          orientation="right"
          width={112}
          hide={narrow}
          tickLine={false}
          axisLine={false}
          domain={[0, steps.at(-1)!]}
          ticks={steps}
          tickMargin={8}
          tickFormatter={(value: number) => shown(metric, value)}
        />
        <ChartTooltip
          isAnimationActive={false}
          content={
            <ChartTooltipContent
              title={(label) => day(noon(label))}
              rows={(d: (typeof data)[number]) => [
                ...(metric === "failed" ? [] : [[names[metric], shown(metric, d.rest)] as [ReactNode, ReactNode]]),
                ["Calls", d.calls.toLocaleString()],
                ["Failed", d.failed + " · " + share(d.failed, d.calls)],
                ...(part ? [[part.title, d.part] as [ReactNode, ReactNode]] : []),
              ]}
            />
          }
        />
        <Bar dataKey="part" stackId="day" fill="var(--color-part)" isAnimationActive={false} />
        <Bar
          dataKey="rest"
          stackId="day"
          fill="var(--color-rest)"
          fillOpacity={part ? 0.3 : 1}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  )
}

const heading = "h-8 items-end px-2.5 pb-1.5 text-xs font-medium text-subtle-foreground"
const at = (i: number, count: number) => ({ left: ((i + 0.5) / count) * 100 + "%" })

function Changes({ days, changes }: { days: readonly Day[]; changes: readonly Change[] }) {
  return (
    <div className={cn(columns, "h-6 items-center px-2.5 text-xs text-subtle-foreground")}>
      <span className="truncate">Instructions changed</span>
      <span className="relative h-full">
        {days.map((d, i) => {
          const made = changes.filter((c) => c.day === d.day)
          if (!made.length) return null
          const label =
            day(noon(d.day)) + " · " + made[0]!.title + (made.length > 1 ? " and " + (made.length - 1) + " more" : "")
          return (
            <Hint key={d.day} label={label}>
              <span
                className="absolute top-0 grid h-full w-3 -translate-x-1/2 place-items-center"
                style={at(i, days.length)}
              >
                <span className="size-1.5 rotate-45 rounded-[1px] bg-foreground" />
              </span>
            </Hint>
          )
        })}
      </span>
    </div>
  )
}

function Lane({
  days,
  counts,
  most,
  faint,
}: {
  days: readonly Day[]
  counts: readonly number[]
  most: number
  faint: boolean
}) {
  return (
    <span className="relative h-full">
      {counts.map((count, i) => {
        if (!count) return null
        const size = 4 + Math.sqrt(count / most) * 14
        return (
          <span
            key={i}
            title={day(noon(days[i]!.day)) + " · " + count}
            className={cn("absolute top-1/2 -translate-1/2 rounded-full bg-chart-1", faint && "opacity-45")}
            style={{ ...at(i, counts.length), width: size, height: size }}
          />
        )
      })}
    </span>
  )
}

// A count stands under the calls of the problem it belongs to.
const under =
  "grid grid-cols-[minmax(0,1fr)_6rem_4rem_3.5rem] items-center px-2.5 pr-[4.125rem] max-sm:grid-cols-[minmax(0,1fr)_4rem_2.5rem] max-sm:pr-2.5"

function Threads({ threads }: { threads: NonNullable<Row["agent"]>["threads"] }) {
  return threads.slice(0, 5).map((thread) => (
    <div key={thread.id} data-thread={thread.id} className={cn(under, "h-6 text-muted-foreground")}>
      <span className="truncate" title={thread.title || thread.id}>
        {thread.title || "Untitled thread"}
      </span>
      <span className="truncate pr-2 text-subtle-foreground max-sm:hidden" title={thread.harness}>
        {thread.harness}
      </span>
      <time className="text-right whitespace-nowrap text-subtle-foreground" title={exactly(thread.last)}>
        {when(thread.last)}
      </time>
      <span className="text-right tabular-nums">{thread.calls}</span>
    </div>
  ))
}

function VossProblem({ problem, calls }: { problem: Problem; calls: readonly Call[] }) {
  return (
    <div className="grid gap-2 px-2.5">
      <p>
        {problem.recovered ? (
          <span className="text-success">
            Working again since{" "}
            <time title={exactly(problem.recovered.Started)}>{when(problem.recovered.Started)}</time>
          </span>
        ) : (
          reasons[problem.outcome]?.[1]
        )}
      </p>
      <table className="w-full max-w-lg text-left tabular-nums [&_td]:py-0.5 [&_th]:py-0.5 [&_th]:font-medium [&_th]:text-subtle-foreground">
        <thead>
          <tr>
            <th>Version</th>
            <th className="text-right">Failed</th>
            <th className="text-right">Completed</th>
            <th className="text-right">Last call</th>
          </tr>
        </thead>
        <tbody>
          {versions(calls, problem).map((v) => (
            <tr key={v.version}>
              <td className="font-mono select-text" title={v.version}>
                {v.version.slice(0, 8) || "Unresolved"}
              </td>
              <td className={v.failed ? "text-right" : "text-right text-muted-foreground"}>{v.failed}</td>
              <td className="text-right">{v.completed}</td>
              <td className="text-right text-muted-foreground" title={exactly(v.last)}>
                {when(v.last)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="-mx-2.5">
        {problem.calls.slice(0, 5).map((call) => (
          <button
            key={call.ID}
            type="button"
            className={cn(
              under,
              "h-6 w-full rounded-full text-left text-muted-foreground hover:bg-muted pointer-coarse:h-10"
            )}
            onClick={() => update({ view: "calls", id: call.ID, operation: null, outcome: null })}
          >
            <span className="truncate">{caller(call)}</span>
            <span className="max-sm:hidden" />
            <time className="text-right whitespace-nowrap text-subtle-foreground" title={exactly(call.Started)}>
              {when(call.Started)}
            </time>
            <span className="text-right whitespace-nowrap tabular-nums">{lasting(call.DurationMS)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function select(chosen: Row | undefined) {
  update(
    {
      problem: chosen?.agent?.id ?? null,
      operation: chosen?.voss?.operation ?? null,
      outcome: chosen?.voss?.outcome ?? null,
    },
    true
  )
}

function Problems({
  title,
  rows,
  days,
  most,
  selected,
  calls,
}: {
  title: string
  rows: readonly Row[]
  days: readonly Day[]
  most: number
  selected?: Row
  calls: readonly Call[]
}) {
  if (!rows.length) return null
  return (
    <section aria-label={title}>
      <div className={cn(columns, heading)}>
        <h2 className="col-span-2">{title}</h2>
        <span className="grid grid-cols-2 text-right max-sm:grid-cols-1">
          <span>Calls</span>
          <span className="max-sm:hidden">Threads</span>
        </span>
      </div>
      <div className="grid gap-px">
        {rows.map((r) => {
          const open = r === selected
          return (
            <div key={r.key}>
              <button
                type="button"
                data-object={r.key}
                aria-expanded={open}
                className={cn(
                  columns,
                  row,
                  "text-left font-medium outline-offset-[-2px] hover:bg-muted aria-expanded:bg-accent",
                  !r.recent && "font-normal text-muted-foreground"
                )}
                onClick={() => select(open ? undefined : r)}
              >
                <span className="truncate pr-3" title={r.title}>
                  {r.title}
                </span>
                <Lane days={days} counts={r.days} most={most} faint={!r.recent} />
                <span className="grid grid-cols-2 text-right tabular-nums max-sm:grid-cols-1">
                  <span>{r.calls.toLocaleString()}</span>
                  <span className="font-normal text-subtle-foreground max-sm:hidden">{r.agent?.spread}</span>
                </span>
              </button>
              {open && (
                <div className="pt-1 pb-3">
                  {r.agent && <Threads threads={r.agent.threads} />}
                  {r.voss && <VossProblem problem={r.voss} calls={calls} />}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Notes({ notes, close }: { notes: readonly Note[]; close: (id: string) => void }) {
  if (!notes.length) return null
  return (
    <section aria-label="Notes">
      <h2 className={cn("flex", heading)}>Notes</h2>
      <div className="grid gap-px">
        {notes.map((note) => (
          <div
            key={note.id}
            data-note={note.id}
            className="group/note flex items-start gap-2 rounded-2xl py-1 pr-1 pl-2.5 hover:bg-muted"
          >
            <p className="min-w-0 flex-1 text-base text-pretty select-text [overflow-wrap:anywhere]">
              {note.text}
              <span className="ml-2 text-xs whitespace-nowrap text-subtle-foreground" title={exactly(note.at)}>
                {[note.title, when(note.at)].filter(Boolean).join(" · ")}
              </span>
            </p>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close note"
              hint="Close note"
              className="-my-0.5 shrink-0 text-subtle-foreground opacity-0 group-hover/note:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              onClick={() => close(note.id)}
            >
              <X />
            </Button>
          </div>
        ))}
      </div>
    </section>
  )
}

export function Overview({
  days,
  changes,
  notes,
  perNote,
  rows,
  selected,
  metric,
  calls,
  close,
}: {
  days: readonly Day[]
  changes: readonly Change[]
  notes: readonly Note[]
  perNote: readonly number[]
  rows: readonly Row[]
  selected?: Row
  metric: Metric
  calls: readonly Call[]
  close: (id: string) => void
}) {
  const pane = useRef<HTMLDivElement>(null)
  useScrollFade(pane)
  // A shared link can open a problem far down the list.
  useEffect(() => {
    pane.current?.querySelector("[aria-expanded=true]")?.scrollIntoView({ block: "center" })
  }, [])
  const most = Math.max(1, ...rows.flatMap((r) => r.days))
  const list = { days, most, selected, calls }
  return (
    <div className="avatar-room flex min-h-0 flex-1 flex-col min-[1440px]:pb-3">
      <div id="overview" ref={pane} className="pane scroll-fade flex-1">
        <div>
          {days.length > 0 && (
            <div className="z-10 bg-background pb-1 sm:sticky sm:top-0">
              <div className={cn(columns, "px-2.5")}>
                <div className="-ml-2.5 max-sm:col-span-3 max-sm:-mr-2.5">
                  <Metrics days={days} notes={perNote} metric={metric} />
                </div>
                <Timeline days={days} notes={perNote} metric={metric} selected={selected} />
              </div>
              <Changes days={days} changes={changes} />
            </div>
          )}
          <Notes notes={notes} close={close} />
          <Problems title="Still happening" rows={rows.filter((r) => r.recent)} {...list} />
          <Problems title="Not seen lately" rows={rows.filter((r) => !r.recent)} {...list} />
        </div>
      </div>
    </div>
  )
}
