// One problem: the days it happened on, then the threads or the calls where it did.
import { BarChart, Row, Rows, Section, Text, clock, day, exactly, update, when } from "voss"
import type { Problem } from "./calls.ts"
import { perDay } from "./timeline.ts"
import type { AgentProblem, Day } from "./timeline.ts"
import { caller, reasons } from "./wording.ts"

const first = 8

function Daily({ days, values }: { days: readonly Day[]; values: readonly number[] }) {
  return (
    <BarChart label="Calls" data={days.map((d, i) => ({ name: day(d.day + "T12:00:00"), value: values[i] ?? 0 }))} />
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
      <Section>
        {problem.recovered ? (
          <Text tone="success" title={exactly(problem.recovered.Started)}>
            Working again since {when(problem.recovered.Started)}
          </Text>
        ) : (
          <Text>{reasons[problem.outcome]?.[1]}</Text>
        )}
      </Section>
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
