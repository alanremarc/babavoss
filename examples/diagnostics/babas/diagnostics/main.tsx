// Show how the work went, one object at a time: a problem, a thread where it happened, a note or a Voss call.
import { useRef } from "react"
import { Column, Document, List, Rows, Text, field, mount, update, useFrame, useResource, when } from "voss"
import type { ColumnView } from "voss"
import { tools } from "./tools.ts"
import { problems } from "./calls.ts"
import { CallFacts, Retention, VossCalls } from "./history.tsx"
import { AllProblems, Home, Range, ranges } from "./home.tsx"
import { CloseNote, NoteText, Notes } from "./notes.tsx"
import { ProblemCalls, ProblemThreads } from "./problem.tsx"
import { Thread } from "./thread.tsx"
import { recentDays, rowsOf, threadsOf } from "./timeline.ts"
import { count, operation, outcome, reason } from "./wording.ts"

const views = { "": "Diagnostics", problems: "All problems", notes: "Notes", calls: "Voss calls" }

function Diagnostics() {
  const frame = useFrame()
  const at = (key: string) => field(frame, key)
  const range = ranges.includes(at("days")) ? at("days") : "14"
  const agents = useResource(() => tools.threads.problems({ days: Number(range), threads: 1000 }), range)
  // Another range keeps the last one in view until it arrives.
  const last = useRef(agents.data)
  if (agents.data) last.current = agents.data
  const found = agents.data ?? last.current
  const failures = {
    ...agents,
    data: found,
    error: agents.error && "Couldn’t read agent threads from T3 Code",
  }
  // One moment per reading keeps every verdict consistent.
  const history = useResource(async () => ({ ...(await tools.history.list()), now: Date.now() }))
  const notes = useResource(() => tools.notes.list({}))

  const now = history.data?.now ?? 0
  const calls = history.data?.items ?? []
  const voss = problems(calls, now)
  // Without T3 Code there are no agent threads, and Voss still has its own calls to show.
  const days = found?.days ?? recentDays(Number(range), now || Date.now())
  const rows = rowsOf(days, found?.problems ?? [], voss)
  const threads = threadsOf(found?.problems ?? [])
  const busy = agents.busy || history.busy || notes.busy
  const nothing = busy ? "" : "Nothing in the last " + range + " days"

  const view = at("view") in views ? (at("view") as keyof typeof views) : ""
  const all = at("show") === "all"
  const [problem, thread, note, call] = ["problem", "thread", "note", "id"].map(at) as [string, string, string, string]
  const showAll = () => update({ show: "all" }, true)
  const openThread = (id: string) => update({ thread: id })

  function ofThread(): ColumnView {
    const failed = threads.get(thread)
    const left = (notes.data ?? []).filter((n) => n.thread === thread)
    return {
      title: failed?.title || left[0]?.title || (busy ? "" : "Untitled thread"),
      detail: failed && failed.harness + " · last failure " + when(failed.last),
      reads: [failures, notes],
      work: (
        <List>
          <Thread problems={failed?.problems ?? []} notes={left} empty={nothing} />
        </List>
      ),
    }
  }
  function ofCall(): ColumnView {
    const one = calls.find((c) => c.ID === call)
    if (!one) return { title: "Voss call", detail: busy ? "" : "No longer in the history", reads: history }
    const label = outcome(one, now)
    const like = voss.find((p) => p.calls.includes(one))
    return {
      title: operation(one.Operation),
      name: operation(one.Operation) + " · " + label,
      detail: (
        <Text as="span" tone={like && "danger"}>
          {label}
        </Text>
      ),
      reads: history,
      work: (
        <Document>
          <CallFacts call={one} like={at("operation") ? undefined : like} />
        </Document>
      ),
    }
  }
  function ofVossProblem(): ColumnView {
    const one = voss.find((p) => p.operation === at("operation") && p.outcome === at("outcome"))
    const name = operation(at("operation"))
    return {
      title: reason(at("outcome")),
      name: reason(at("outcome")) + " · " + name,
      detail: one ? name + " · " + count(one.calls.length, "call") : name,
      reads: history,
      work: (
        <Document>
          {one ? <ProblemCalls problem={one} days={days} all={all} onMore={showAll} /> : <Rows empty={nothing} />}
        </Document>
      ),
    }
  }
  function ofProblem(): ColumnView {
    const one = found?.problems.find((p) => p.id === problem)
    return {
      title: one?.title ?? (busy ? "" : "Problem"),
      detail: one ? count(one.calls, "call") + " in " + count(one.spread, "thread") : nothing,
      reads: failures,
      work: one && (
        <Document>
          <ProblemThreads problem={one} days={days} all={all} onMore={showAll} onThread={openThread} />
        </Document>
      ),
    }
  }
  function ofNote(): ColumnView {
    const one = notes.data?.find((n) => n.id === note)
    return {
      title: "Note",
      detail: one ? when(one.at) : busy ? "" : "Closed",
      actions: one && <CloseNote id={one.id} onClosed={notes.refresh} />,
      reads: notes,
      work: one && (
        <Document>
          <NoteText note={one} onThread={openThread} />
        </Document>
      ),
    }
  }
  function ofView(view: keyof typeof views): ColumnView {
    if (view === "problems")
      return {
        title: views.problems,
        detail: "Last " + range + " days",
        reads: [failures, history],
        work: (
          <List>
            <AllProblems rows={rows} empty={nothing} />
          </List>
        ),
      }
    if (view === "notes")
      return {
        title: views.notes,
        reads: notes,
        work: (
          <List>
            <Notes notes={notes.data ?? []} empty={busy ? "" : "None"} />
          </List>
        ),
      }
    if (view === "calls")
      return {
        title: views.calls,
        actions: history.data && <Retention limit={history.data.limit} refresh={history.refresh} />,
        reads: history,
        work: <VossCalls calls={calls} now={now} q={at("q")} all={all} onMore={showAll} empty={busy ? "" : "None"} />,
      }
    return {
      title: views[""],
      detail: <Range value={range} />,
      reads: [failures, history, notes],
      work: (
        <List>
          <Home rows={rows} notes={notes.data?.length} empty={nothing} />
        </List>
      ),
    }
  }

  return (
    <Column
      id="project/diagnostics/diagnostics"
      levels={[
        { show: () => ofView("") },
        { fields: ["view"], open: !!view, leave: { show: null, q: null }, show: () => ofView(view) },
        { fields: ["problem"], leave: { show: null }, show: ofProblem },
        { fields: ["operation", "outcome"], leave: { show: null }, show: ofVossProblem },
        { fields: ["note"], list: { title: views.notes, at: { view: "notes" } }, show: ofNote },
        { fields: ["id"], list: { title: views.calls, at: { view: "calls" } }, show: ofCall },
        { fields: ["thread"], show: ofThread },
      ]}
    />
  )
}
mount(<Diagnostics />)
