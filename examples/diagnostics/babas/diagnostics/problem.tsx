// One problem: the days it happened on, then the threads or the calls where it did.
import { Bar, BarChart, XAxis } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Row,
  Rows,
  clock,
  day,
  exactly,
  update,
  when,
} from "@voss/baba"
import type { Problem } from "./calls.ts"
import { perDay } from "./timeline.ts"
import type { AgentProblem, Day } from "./timeline.ts"
import { caller, reasons } from "./wording.ts"

const first = 8
const noon = (date: string) => day(date + "T12:00:00")

function Daily({ days, values }: { days: readonly Day[]; values: readonly number[] }) {
  // Four dates fit beside each other at 320 px, counted back from today.
  const every = Math.ceil(days.length / 4)
  return (
    <ChartContainer
      role="img"
      aria-label="Calls per day"
      config={{ calls: { label: "Calls", color: "var(--chart-1)" } }}
      className="h-20"
    >
      <BarChart
        accessibilityLayer
        data={days.map((d, i) => ({ day: d.day, calls: values[i] ?? 0 }))}
        margin={{ top: 4, right: 10, bottom: 0, left: 10 }}
        barCategoryGap="15%"
      >
        <XAxis
          dataKey="day"
          axisLine={{ stroke: "var(--border)" }}
          tickLine={false}
          height={20}
          tickMargin={4}
          interval={0}
          tickFormatter={(date: string, i: number) => ((days.length - 1 - i) % every ? "" : noon(date))}
        />
        <ChartTooltip isAnimationActive={false} content={<ChartTooltipContent title={noon} />} />
        <Bar dataKey="calls" fill="var(--color-calls)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ChartContainer>
  )
}

interface More {
  all: boolean
  onMore: () => void
}
export function ProblemThreads({
  problem,
  days,
  all,
  onMore,
  onThread,
}: More & { problem: AgentProblem; days: readonly Day[]; onThread: (id: string) => void }) {
  const threads = all ? problem.threads : problem.threads.slice(0, first)
  return (
    <>
      <Daily days={days} values={problem.days} />
      <Rows title="Threads" more={problem.threads.length - threads.length} onMore={onMore}>
        {threads.map((thread) => (
          <Row
            key={thread.id}
            id={thread.id}
            title={thread.title || "Untitled thread"}
            detail={thread.harness}
            value={thread.calls.toLocaleString()}
            onOpen={() => onThread(thread.id)}
          />
        ))}
      </Rows>
    </>
  )
}

export function ProblemCalls({ problem, days, all, onMore }: More & { problem: Problem; days: readonly Day[] }) {
  const calls = all ? problem.calls : problem.calls.slice(0, first)
  return (
    <>
      <p className="px-2.5 text-base">
        {problem.recovered ? (
          <span className="text-success" title={exactly(problem.recovered.Started)}>
            Working again since {when(problem.recovered.Started)}
          </span>
        ) : (
          reasons[problem.outcome]?.[1]
        )}
      </p>
      <Daily
        days={days}
        values={perDay(
          days,
          problem.calls.map((c) => c.Started)
        )}
      />
      <Rows title="Calls" more={problem.calls.length - calls.length} onMore={onMore}>
        {calls.map((call) => (
          <Row
            key={call.ID}
            id={call.ID}
            title={day(call.Started) + ", " + clock(call.Started)}
            detail={caller(call)}
            onOpen={() => update({ id: call.ID })}
          />
        ))}
      </Rows>
    </>
  )
}
