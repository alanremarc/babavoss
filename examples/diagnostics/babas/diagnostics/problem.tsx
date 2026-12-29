// One problem beside the table: its days, then the threads or versions where it happened.
import type { ReactNode } from "react"
import { Sheet, Table, TableCell, TableHead, TableRow, exactly, lasting, update, when } from "@voss/baba"
import { versions } from "./calls.ts"
import type { Call, Problem as VossProblem } from "./calls.ts"
import { Daily, deselect } from "./overview.tsx"
import type { AgentProblem, Day, Row } from "./timeline.ts"
import { caller, reasons } from "./wording.ts"

const number = "text-right tabular-nums"
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="px-2.5 pb-1 text-base font-medium">{title}</h3>
      {children}
    </section>
  )
}
function Moment({ at }: { at: string }) {
  return (
    <TableCell className={number + " text-muted-foreground"} title={exactly(at)}>
      {when(at)}
    </TableCell>
  )
}

function Threads({ problem }: { problem: AgentProblem }) {
  const more = problem.spread - problem.threads.length
  return (
    <Part title="Threads">
      <Table>
        <thead>
          <tr>
            <TableHead>Thread</TableHead>
            <TableHead className="w-28">Agent</TableHead>
            <TableHead className="w-14 text-right">Calls</TableHead>
            <TableHead className="w-20 text-right">Last seen</TableHead>
          </tr>
        </thead>
        <tbody>
          {problem.threads.map((thread) => (
            <TableRow key={thread.id} data-thread={thread.id} className="h-8 pointer-coarse:h-8">
              <TableCell title={thread.title || thread.id}>{thread.title || "Untitled thread"}</TableCell>
              <TableCell className="text-muted-foreground" title={thread.harness}>
                {thread.harness}
              </TableCell>
              <TableCell className={number}>{thread.calls}</TableCell>
              <Moment at={thread.last} />
            </TableRow>
          ))}
        </tbody>
      </Table>
      {more > 0 && <p className="px-2.5 pt-1 text-subtle-foreground">{more} more</p>}
    </Part>
  )
}

function Versions({ problem, calls }: { problem: VossProblem; calls: readonly Call[] }) {
  return (
    <Part title="Versions">
      <Table>
        <thead>
          <tr>
            <TableHead>Version</TableHead>
            <TableHead className="w-18 text-right">Failed</TableHead>
            <TableHead className="w-22 text-right">Completed</TableHead>
            <TableHead className="w-20 text-right">Last call</TableHead>
          </tr>
        </thead>
        <tbody>
          {versions(calls, problem).map((v) => (
            <TableRow key={v.version} className="h-8 pointer-coarse:h-8">
              <TableCell className="font-mono select-text" title={v.version}>
                {v.version.slice(0, 8) || "Unresolved"}
              </TableCell>
              <TableCell className={number}>{v.failed}</TableCell>
              <TableCell className={number}>{v.completed}</TableCell>
              <Moment at={v.last} />
            </TableRow>
          ))}
        </tbody>
      </Table>
    </Part>
  )
}

function Calls({ problem }: { problem: VossProblem }) {
  return (
    <Part title="Calls">
      <Table>
        <thead>
          <tr>
            <TableHead>Caller</TableHead>
            <TableHead className="w-20 text-right">Duration</TableHead>
            <TableHead className="w-20 text-right">Started</TableHead>
          </tr>
        </thead>
        <tbody>
          {problem.calls.slice(0, 12).map((call) => (
            <TableRow
              key={call.ID}
              className="h-8"
              onClick={() => update({ view: "calls", id: call.ID, operation: null, outcome: null })}
            >
              <TableCell title={caller(call)}>
                <button type="button" className="block max-w-full cursor-pointer truncate rounded-sm">
                  {caller(call)}
                </button>
              </TableCell>
              <TableCell className={number}>{lasting(call.DurationMS)}</TableCell>
              <Moment at={call.Started} />
            </TableRow>
          ))}
        </tbody>
      </Table>
    </Part>
  )
}

export function ProblemSheet({ row, days, calls }: { row: Row; days: readonly Day[]; calls: readonly Call[] }) {
  const { agent, voss } = row
  const spread = agent ? " in " + agent.spread + (agent.spread === 1 ? " thread" : " threads") : ""
  return (
    <Sheet
      title={row.title}
      description={row.calls.toLocaleString() + (row.calls === 1 ? " call" : " calls") + spread}
      onClose={deselect}
    >
      <div className="pane grid flex-1 content-start gap-5 px-1.5 py-3 max-sm:avatar-room">
        {voss && (
          <p className="px-2.5 text-base">
            {voss.recovered ? (
              <span className="text-success">
                Working again since <time title={exactly(voss.recovered.Started)}>{when(voss.recovered.Started)}</time>
              </span>
            ) : (
              reasons[voss.outcome]?.[1]
            )}
          </p>
        )}
        <Daily
          className="h-32 pr-2"
          days={days}
          values={row.days}
          label={row.title}
          facts={(_, value) => [["Calls", value.toLocaleString()]]}
        />
        {agent && <Threads problem={agent} />}
        {voss && <Versions problem={voss} calls={calls} />}
        {voss && <Calls problem={voss} />}
      </div>
    </Sheet>
  )
}
