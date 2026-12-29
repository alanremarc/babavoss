// The figures of the range, one of them per day, and every problem in a table.
import { useRef, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Status,
  Table,
  TableCell,
  TableHead,
  TableRow,
  cn,
  day,
  exactly,
  update,
  useScrollFade,
  when,
} from "@voss/baba"
import { ticks, total } from "./timeline.ts"
import type { Day, Row } from "./timeline.ts"

export const metrics = ["failed", "calls", "time", "resets"] as const
export type Metric = (typeof metrics)[number]
export type Change = { hash: string; day: string; title: string }

const small = window.matchMedia("(max-width: 681px)")
const useSmall = () =>
  useSyncExternalStore(
    (changed) => {
      small.addEventListener("change", changed)
      return () => small.removeEventListener("change", changed)
    },
    () => small.matches
  )
const noon = (day: string) => day + "T12:00:00"
const hours = (minutes: number) =>
  minutes >= 60 ? (minutes / 60).toFixed(minutes < 600 ? 1 : 0) + " h" : Math.round(minutes) + " min"
const share = (part: number, whole: number) => (whole ? ((part / whole) * 100).toFixed(1) + "%" : "–")
const names: Record<Metric, string> = {
  failed: "Failed calls",
  calls: "Calls",
  time: "Command time",
  resets: "Context resets",
}
const read: Record<Metric, (d: Day) => number> = {
  failed: (d) => d.failed,
  calls: (d) => d.calls,
  time: (d) => d.seconds / 60,
  resets: (d) => d.compactions,
}
const shown = (metric: Metric, value: number) => (metric === "time" ? hours(value) : value.toLocaleString())
const card = "rounded-2xl border border-border-subtle bg-card"

function Figures({ days, metric }: { days: readonly Day[]; metric: Metric }) {
  const sum = (name: Metric) => total(days.map(read[name]))
  const worked = days.filter((d) => d.calls).length || 1
  return (
    <div role="group" aria-label="Measure" className="grid grid-cols-4 gap-3 max-[681px]:grid-cols-2 max-[681px]:gap-2">
      {metrics.map((name) => (
        <button
          key={name}
          type="button"
          aria-pressed={name === metric}
          className={cn(card, "grid gap-0.5 px-4 py-3 text-left hover:border-input aria-pressed:border-chart-1")}
          onClick={() => update({ metric: name === "failed" ? null : name }, true)}
        >
          <span className="text-muted-foreground">{names[name]}</span>
          <span className="text-2xl font-semibold tabular-nums">{shown(name, sum(name))}</span>
          <span className="text-xs text-subtle-foreground tabular-nums">
            {name === "failed"
              ? share(sum("failed"), sum("calls")) + " of calls"
              : shown(name, Math.round(sum(name) / worked)) + " a day"}
          </span>
        </button>
      ))}
    </div>
  )
}

/** Bars for every day of the range. The page and a problem's details share it. */
export function Daily({
  days,
  values,
  label,
  format = (value) => value.toLocaleString(),
  minutes,
  labels = 5,
  facts,
  className,
}: {
  days: readonly Day[]
  values: readonly number[]
  label: string
  format?: (value: number) => string
  minutes?: boolean
  /** How many days have a date under them, counted back from today. */
  labels?: number
  facts: (day: Day, value: number) => [ReactNode, ReactNode][]
  className?: string
}) {
  const steps = ticks(Math.max(1, ...values), minutes)
  const every = Math.ceil(days.length / labels)
  const data = days.map((d, i) => ({ ...d, value: values[i] ?? 0 }))
  return (
    <ChartContainer
      role="img"
      aria-label={label + " per day"}
      config={{ value: { color: "var(--chart-1)" } }}
      className={className}
    >
      <BarChart accessibilityLayer data={data} margin={{ top: 6, right: 10, bottom: 0, left: 0 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          height={22}
          tickMargin={6}
          interval={0}
          tickFormatter={(value: string, i: number) => ((days.length - 1 - i) % every ? "" : day(noon(value)))}
        />
        <YAxis
          width={minutes ? 44 : 34}
          tickLine={false}
          axisLine={false}
          domain={[0, steps.at(-1)!]}
          ticks={[0, ...steps]}
          tickMargin={4}
          tickFormatter={(value: number) => (value ? format(value) : "0")}
        />
        <ChartTooltip
          isAnimationActive={false}
          content={
            <ChartTooltipContent
              title={(label) => day(noon(label))}
              rows={(d: (typeof data)[number]) => facts(d, d.value)}
            />
          }
        />
        <Bar dataKey="value" fill="var(--color-value)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}

function Trend({ counts }: { counts: readonly number[] }) {
  const most = Math.max(1, ...counts)
  return (
    <span aria-hidden className="flex h-5 items-end gap-px">
      {counts.map((count, i) => (
        <span
          key={i}
          className={cn("min-w-px flex-1 rounded-[1px]", count ? "bg-chart-1" : "bg-border")}
          style={{ height: count ? Math.max(15, (count / most) * 100) + "%" : 1 }}
        />
      ))}
    </span>
  )
}

function select(row: Row | undefined) {
  update(
    {
      problem: row?.agent?.id ?? null,
      operation: row?.voss?.operation ?? null,
      outcome: row?.voss?.outcome ?? null,
    },
    true
  )
}
export const deselect = () => select(undefined)

const wide = "max-[861px]:hidden"
const number = "text-right tabular-nums"

function Problems({ rows, selected, empty }: { rows: readonly Row[]; selected?: Row; empty: string }) {
  return (
    <section aria-label="Problems" className={cn(card, "p-1.5")}>
      <Table>
        <thead>
          <tr>
            <TableHead>Problem</TableHead>
            <TableHead className={cn("w-28", wide)}>Status</TableHead>
            <TableHead className="w-40 max-[681px]:hidden">Trend</TableHead>
            <TableHead className="w-20 text-right max-[681px]:w-16">Calls</TableHead>
            <TableHead className={cn("w-20 text-right", wide)}>Threads</TableHead>
            <TableHead className="w-24 text-right max-[681px]:w-22">Last seen</TableHead>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const open = row === selected
            return (
              <TableRow
                key={row.key}
                data-object={row.key}
                data-selected={open || undefined}
                onClick={() => select(open ? undefined : row)}
              >
                <TableCell title={row.title}>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    className="block max-w-full cursor-pointer truncate rounded-sm text-base font-medium"
                  >
                    {row.title}
                  </button>
                </TableCell>
                <TableCell className={wide}>
                  <Status value={row.recent ? "ongoing" : "quiet"} />
                </TableCell>
                <TableCell className="max-[681px]:hidden">
                  <Trend counts={row.days} />
                </TableCell>
                <TableCell className={number}>{row.calls.toLocaleString()}</TableCell>
                <TableCell className={cn(number, wide)}>{row.agent?.spread ?? "–"}</TableCell>
                <TableCell className={cn(number, "text-muted-foreground")} title={exactly(row.last)}>
                  {when(row.last)}
                </TableCell>
              </TableRow>
            )
          })}
        </tbody>
      </Table>
      {!rows.length && <p className="px-2.5 py-6 text-center text-muted-foreground">{empty}</p>}
    </section>
  )
}

export function Overview({
  days,
  changes,
  rows,
  selected,
  metric,
  empty,
}: {
  days: readonly Day[]
  changes: readonly Change[]
  rows: readonly Row[]
  selected?: Row
  metric: Metric
  empty: string
}) {
  const pane = useRef<HTMLDivElement>(null)
  useScrollFade(pane)
  const narrow = useSmall()
  return (
    <div className="avatar-room flex min-h-0 flex-1 flex-col min-[1440px]:pb-3">
      <div id="overview" ref={pane} className="pane scroll-fade grid flex-1 content-start gap-3 max-[681px]:gap-2">
        {days.length > 0 && (
          <>
            <Figures days={days} metric={metric} />
            <section id="timeline" className={cn(card, "py-3 pr-3 pl-2")}>
              <h2 className="px-2 pb-2 text-base font-medium">{names[metric]}</h2>
              <Daily
                className="h-52 max-[681px]:h-40"
                labels={narrow ? 5 : 10}
                days={days}
                values={days.map(read[metric])}
                label={names[metric]}
                format={(value) => shown(metric, value)}
                minutes={metric === "time"}
                facts={(d, value) => {
                  const made = changes.filter((c) => c.day === d.day).length
                  return [
                    ...(metric === "time" || metric === "resets"
                      ? [[names[metric], shown(metric, value)] as [ReactNode, ReactNode]]
                      : []),
                    ["Calls", d.calls.toLocaleString()],
                    ["Failed", d.failed + " · " + share(d.failed, d.calls)],
                    ...(made ? [["Instruction changes", made] as [ReactNode, ReactNode]] : []),
                  ]
                }}
              />
            </section>
          </>
        )}
        <Problems rows={rows} selected={selected} empty={empty} />
      </div>
    </div>
  )
}
