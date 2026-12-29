// The first level: what keeps failing across threads, then the way to everything else.
import { Picker, Row, Rows, update } from "@voss/baba"
import { across } from "./timeline.ts"
import type { Row as ProblemRow } from "./timeline.ts"
import { count, operation, reason } from "./wording.ts"

export const ranges = ["7", "14", "30"]
const first = 6

export function Range({ value }: { value: string }) {
  return (
    <Picker
      aria-label="Range"
      className="-ml-1.5 bg-transparent px-0.5 text-base hover:bg-muted"
      value={value}
      onChange={(e) => update({ days: e.target.value === "14" ? null : e.target.value }, true)}
    >
      {ranges.map((days) => (
        <option key={days} value={days}>
          Last {days} days
        </option>
      ))}
    </Picker>
  )
}

function Problem({ row: { key, calls, agent, voss } }: { row: ProblemRow }) {
  return agent ? (
    <Row
      id={key}
      title={agent.title}
      value={count(agent.spread, "thread")}
      onOpen={() => update({ problem: agent.id })}
    />
  ) : (
    <Row
      id={key}
      title={reason(voss!.outcome)}
      detail={operation(voss!.operation)}
      value={count(calls, "call")}
      onOpen={() => update({ operation: voss!.operation, outcome: voss!.outcome })}
    />
  )
}

export function Home({ rows, notes, empty }: { rows: readonly ProblemRow[]; notes?: number; empty: string }) {
  return (
    <>
      <Rows title="Problems across threads" empty={empty}>
        {across(rows)
          .slice(0, first)
          .map((row) => (
            <Problem key={row.key} row={row} />
          ))}
      </Rows>
      <Rows title="More">
        <Row id="problems" title="All problems" value={rows.length || ""} onOpen={() => update({ view: "problems" })} />
        <Row id="notes" title="Notes" value={notes ?? ""} onOpen={() => update({ view: "notes" })} />
        <Row id="calls" title="Voss calls" onOpen={() => update({ view: "calls" })} />
      </Rows>
    </>
  )
}

export function AllProblems({ rows, empty }: { rows: readonly ProblemRow[]; empty: string }) {
  if (!rows.length) return <Rows empty={empty} />
  const list = (recent: boolean) =>
    rows.filter((row) => row.recent === recent).map((row) => <Problem key={row.key} row={row} />)
  return (
    <>
      <Rows title="Still happening">{list(true)}</Rows>
      <Rows title="Quiet lately">{list(false)}</Rows>
    </>
  )
}
