// Show how the work went: what failed across agent threads and Voss calls, when, and what agents noted.
import { useRef, useState } from "react"
import { CircleCheck } from "lucide-react"
import {
  Page,
  Refresh,
  SearchField,
  Segmented,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
} from "@voss/baba"
import { tools } from "../../dist/client.ts"
import { problems } from "./calls.ts"
import { Retention, VossCalls } from "./history.tsx"
import { Overview, metrics } from "./overview.tsx"
import type { Metric, Note } from "./overview.tsx"
import { perDay, rowsOf } from "./timeline.ts"
import type { Day } from "./timeline.ts"
import { operation, outcome, reason } from "./wording.ts"

const ranges = ["7", "14", "30"]

/** Without T3 Code there are no agent threads, and Voss still has its own calls to show. */
function recentDays(count: number, now: number): Day[] {
  return Array.from({ length: count }, (_, i) => {
    const at = new Date(now)
    at.setDate(at.getDate() - (count - 1 - i))
    const day = [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0")).join("-")
    return { day, calls: 0, failed: 0, seconds: 0, compactions: 0 }
  })
}

function Diagnostics() {
  const frame = useFrame()
  const asked = field(frame, "days")
  const range = ranges.includes(asked) ? asked : "30"
  const agents = useResource(() => tools.threads.problems({ days: Number(range) }), range)
  // Another range keeps the last one in view until it arrives.
  const last = useRef(agents.data)
  if (agents.data) last.current = agents.data
  const threads = agents.data ?? last.current
  // One moment per reading keeps every verdict consistent.
  const history = useResource(async () => ({ ...(await tools.history.list()), now: Date.now() }))
  const notes = useResource<Note[]>(() => tools.notes.list({ closed: true }))
  const [closed, setClosed] = useState<string[]>([])
  const [failure, setFailure] = useState("")

  const now = history.data?.now ?? 0
  const calls = history.data?.items ?? []
  const voss = problems(calls, now)
  const id = field(frame, "id")
  const face = field(frame, "view") === "calls" || id ? "calls" : "overview"
  const days = threads?.days ?? (agents.error ? recentDays(Number(range), now || Date.now()) : [])
  const rows = rowsOf(days, threads?.problems ?? [], voss, (p) => reason(p.outcome) + " · " + operation(p.operation))
  const selected = rows.find((r) =>
    r.agent
      ? r.agent.id === field(frame, "problem")
      : r.voss!.operation === field(frame, "operation") && r.voss!.outcome === field(frame, "outcome")
  )
  const metric = metrics.find((m) => m === field(frame, "metric")) ?? "failed"
  const open = (notes.data ?? []).filter((n) => !n.closed && !closed.includes(n.id))
  const call = id ? calls.find((c) => c.ID === id) : undefined
  useDescription(frame, {
    title:
      face === "calls"
        ? call
          ? operation(call.Operation) + " · " + outcome(call, now).label
          : "Voss calls"
        : (selected?.title ?? "Diagnostics"),
  })
  async function close(note: string) {
    setClosed((all) => [...all, note])
    setFailure("")
    try {
      await tools.notes.close({ id: note })
    } catch {
      setClosed((all) => all.filter((n) => n !== note))
      setFailure("Couldn’t close the note")
    }
  }
  function refresh() {
    agents.refresh()
    history.refresh()
    notes.refresh()
  }
  const busy = agents.busy || history.busy || notes.busy
  const quiet = !busy && !rows.length && !open.length && !agents.error && !history.error
  const work = days.reduce((sum, d) => sum + d.calls, 0)
  return (
    <Page
      id="project/diagnostics/diagnostics"
      title="Diagnostics"
      context={face === "overview" && work ? work.toLocaleString() + " calls" : undefined}
      error={
        failure ||
        (face === "calls"
          ? history.error
          : agents.error
            ? "Couldn’t read agent threads from T3 Code"
            : (history.error ?? notes.error))
      }
      faces={
        <Segmented
          label="Show"
          value={face}
          options={[
            { value: "overview", label: "Overview" },
            { value: "calls", label: "Voss calls" },
          ]}
          onChange={(next) =>
            update({
              view: next === "calls" ? next : null,
              id: null,
              q: null,
              problem: null,
              operation: null,
              outcome: null,
            })
          }
        />
      }
      controls={
        <>
          {face === "calls" ? (
            <SearchField
              placeholder="Find a call"
              search={field(frame, "q")}
              onSearch={(q) => update({ q: q || null, id: null, view: "calls" }, true)}
            />
          ) : (
            <Segmented
              className="ml-auto max-[681px]:ml-0 max-[681px]:mr-auto"
              label="Range"
              value={range}
              options={ranges.map((value) => ({ value, label: value + " days" }))}
              onChange={(next) => update({ days: next === "30" ? null : next }, true)}
            />
          )}
          <Refresh busy={busy} onClick={refresh} />
          {face === "calls" && history.data && <Retention limit={history.data.limit} refresh={history.refresh} />}
        </>
      }
    >
      {face === "calls" ? (
        <VossCalls
          calls={calls}
          problems={voss}
          now={now}
          id={id}
          search={field(frame, "q")}
          loading={history.busy && !history.data && (history.waiting ? "Reading history…" : "")}
        />
      ) : quiet ? (
        <div
          id="quiet"
          className="grid flex-1 content-center justify-items-center gap-3 pb-20 text-base text-muted-foreground"
        >
          <CircleCheck className="size-6 text-success" />
          Nothing failed in {range} days
        </div>
      ) : (
        <Overview
          days={days}
          changes={threads?.changes ?? []}
          notes={open}
          perNote={perDay(
            days,
            (notes.data ?? []).map((n) => n.at)
          )}
          rows={rows}
          selected={selected}
          metric={metric as Metric}
          calls={calls}
          close={(note) => void close(note)}
        />
      )}
    </Page>
  )
}
mount(<Diagnostics />)
