// Show how the work went, one object at a time: a problem, a thread where it happened, a note or a Voss call.
import { useRef } from "react"
import type { ReactNode } from "react"
import { Refresh, Screen, Text, field, mount, update, useDescription, useFrame, useResource, when } from "voss"
import type { Patch } from "voss"
import { tools } from "../../dist/client.ts"
import { problems } from "./calls.ts"
import { CallFacts, Retention, VossCalls } from "./history.tsx"
import { AllProblems, Home, Range, ranges } from "./home.tsx"
import { CloseNote, NoteText, Notes } from "./notes.tsx"
import { ProblemCalls, ProblemThreads } from "./problem.tsx"
import { Thread } from "./thread.tsx"
import { recentDays, rowsOf, threadsOf } from "./timeline.ts"
import { count, operation, outcome, reason } from "./wording.ts"

type View = { title: string; name?: string; detail?: ReactNode; actions?: ReactNode; body: ReactNode }
const levels = { "": "Diagnostics", problems: "All problems", notes: "Notes", calls: "Voss calls" }

function Diagnostics() {
  const frame = useFrame()
  const at = (key: string) => field(frame, key)
  const range = ranges.includes(at("days")) ? at("days") : "14"
  const agents = useResource(() => tools.threads.problems({ days: Number(range), threads: 1000 }), range)
  // Another range keeps the last one in view until it arrives.
  const last = useRef(agents.data)
  if (agents.data) last.current = agents.data
  const found = agents.data ?? last.current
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

  const view = at("view") in levels ? (at("view") as keyof typeof levels) : ""
  const all = at("show") === "all"
  const [problem, thread, note, call] = ["problem", "thread", "note", "id"].map(at) as [string, string, string, string]
  const showAll = () => update({ show: "all" }, true)
  const openThread = (id: string) => update({ thread: id })

  function ofThread(): View {
    const failed = threads.get(thread)
    const left = (notes.data ?? []).filter((n) => n.thread === thread)
    return {
      title: failed?.title || left[0]?.title || (busy ? "" : "Untitled thread"),
      detail: failed && failed.harness + " · last failure " + when(failed.last),
      body: <Thread problems={failed?.problems ?? []} notes={left} empty={nothing} />,
    }
  }
  function ofCall(): View {
    const one = calls.find((c) => c.ID === call)
    if (!one) return { title: "Voss call", detail: busy ? "" : "No longer in the history", body: null }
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
      body: <CallFacts call={one} like={at("operation") ? undefined : like} />,
    }
  }
  function ofVossProblem(): View {
    const one = voss.find((p) => p.operation === at("operation") && p.outcome === at("outcome"))
    const name = operation(at("operation"))
    return {
      title: reason(at("outcome")),
      name: reason(at("outcome")) + " · " + name,
      detail: one ? name + " · " + count(one.calls.length, "call") : name,
      body: one ? <ProblemCalls problem={one} days={days} all={all} onMore={showAll} /> : <p>{nothing}</p>,
    }
  }
  function ofProblem(): View {
    const one = found?.problems.find((p) => p.id === problem)
    return {
      title: one?.title ?? (busy ? "" : "Problem"),
      detail: one ? count(one.calls, "call") + " in " + count(one.spread, "thread") : nothing,
      body: one && <ProblemThreads problem={one} days={days} all={all} onMore={showAll} onThread={openThread} />,
    }
  }
  function ofNote(): View {
    const one = notes.data?.find((n) => n.id === note)
    return {
      title: "Note",
      detail: one ? when(one.at) : busy ? "" : "Closed",
      actions: one && <CloseNote id={one.id} onClosed={notes.refresh} />,
      body: one && <NoteText note={one} onThread={openThread} />,
    }
  }
  function ofView(): View {
    if (view === "problems")
      return {
        title: levels.problems,
        detail: "Last " + range + " days",
        body: <AllProblems rows={rows} empty={nothing} />,
      }
    if (view === "notes")
      return { title: levels.notes, body: <Notes notes={notes.data ?? []} empty={busy ? "" : "None"} /> }
    if (view === "calls")
      return {
        title: levels.calls,
        actions: history.data && <Retention limit={history.data.limit} refresh={history.refresh} />,
        body: <VossCalls calls={calls} now={now} q={at("q")} all={all} onMore={showAll} empty={busy ? "" : "None"} />,
      }
    return {
      title: levels[""],
      detail: <Range value={range} />,
      body: <Home rows={rows} notes={notes.data?.length} empty={nothing} />,
    }
  }

  // The innermost object in the address is on the screen. Back takes it out, and the one around it returns.
  const inside: [boolean, () => View, Patch][] = [
    [true, ofView, { view: null, show: null, q: null }],
    [!!problem, ofProblem, { problem: null, show: null }],
    [!!at("operation"), ofVossProblem, { operation: null, outcome: null, show: null }],
    [!!note, ofNote, { note: null }],
    [!!call, ofCall, { id: null }],
    [!!thread, ofThread, { thread: null }],
  ]
  const path = inside.filter(([open]) => open)
  const [, current, out] = path.at(-1)!
  const shown = current()
  const above = path.at(-2)
  // A note or a call can be opened by its address alone. Its list is still the level above.
  const list = !view && above?.[1] === ofView ? (note ? "notes" : call ? "calls" : "") : ""
  const back = above
    ? {
        label: list ? levels[list] : above[1]().title || levels[""],
        onClick: () => update({ ...out, ...(list && { view: list }) }),
      }
    : view
      ? { label: levels[""], onClick: () => update(out) }
      : undefined
  useDescription(frame, { title: shown.name ?? (shown.title || levels[""]) })
  return (
    <Screen
      id="project/diagnostics/diagnostics"
      place={[view, problem, at("operation"), at("outcome"), note, call, thread].join(" ")}
      title={shown.title}
      detail={shown.detail}
      back={back}
      error={
        agents.error && !view && !call && !at("operation")
          ? "Couldn’t read agent threads from T3 Code"
          : (history.error ?? notes.error)
      }
      actions={
        <>
          {shown.actions}
          <Refresh
            busy={busy}
            onClick={() => {
              agents.refresh()
              history.refresh()
              notes.refresh()
            }}
          />
        </>
      }
    >
      {shown.body}
    </Screen>
  )
}
mount(<Diagnostics />)
