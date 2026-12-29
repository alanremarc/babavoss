// Lead with what is failing and whether it still is. Single calls and retention stay one step away.
import { useState } from "react"
import { CircleCheck, CircleDashed, CircleX, Clock3, History } from "lucide-react"
import {
  Button,
  Caption,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Page,
  Refresh,
  SearchField,
  Segmented,
  Split,
  exactly,
  field,
  lasting,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
  when,
} from "@voss/baba"
import { tools } from "../../dist/client.ts"
import { isBad, isRunning, problems, versions } from "./problems.ts"
import type { Call, Problem } from "./problems.ts"

const clear = { view: null, id: null, operation: null, outcome: null, q: null }
const reasons: Record<string, [name: string, next: string]> = {
  started: ["No result recorded", "Check the source before repeating a write."],
  access_denied: ["Access denied", "Compare the caller’s grant with the installed version."],
  invalid_input: ["Invalid input", "Compare the supplied fields with the tool’s help."],
  tool_changed: ["Tool changed", "The installed code differs from the approved version. Restart Voss after a build."],
  source_unavailable: ["Source unavailable", "Check the selected checkout or the upstream service."],
  invalid_result: ["Invalid result", "The response did not match the tool’s output."],
  revision_conflict: ["Revision conflict", "Another edit was saved first. Reopen the current revision."],
  snapshot_too_large: ["Source too large", "The source exceeded the size limit."],
  tool_unavailable: ["Tool unavailable", "Check the scope and the installed tools."],
  execution_failed: ["Execution failed", "Check the tool’s implementation and its source."],
}
const reason = (outcome: string) => reasons[outcome]?.[0] ?? outcome.replaceAll("_", " ")
const operation = (name: string) => name || "Unknown tool"
const caller = (call: Call) => call.Interface + (call.Interface === "cli" ? "" : " · " + call.Caller)

function outcome(call: Call, now: number) {
  if (isRunning(call, now)) return { label: "Running", icon: CircleDashed }
  if (call.Outcome === "completed") return { label: "Completed", icon: CircleCheck }
  if (call.Outcome === "cancelled") return { label: "Cancelled by the caller", icon: CircleDashed }
  return { label: reason(call.Outcome), icon: call.Outcome === "started" ? Clock3 : CircleX }
}

function Retention({ limit, refresh }: { limit: number; refresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(limit)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  async function save() {
    setBusy(true)
    try {
      await tools.history.retain({ limit: value })
      setOpen(false)
      refresh()
    } catch {
      setError("Could not change retention. Check the retention grant.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="ghost"
        className="size-8 p-0 text-muted-foreground pointer-coarse:size-10"
        aria-label="Retention"
        hint="Retention"
        onClick={() => {
          setValue(limit)
          setError("")
          setOpen(true)
        }}
      >
        <History />
      </Button>
      <DialogContent>
        <DialogTitle>History retention</DialogTitle>
        <DialogDescription>
          Keep the latest calls for this project and its worktrees. Reducing the limit permanently removes older
          records.
        </DialogDescription>
        <label className="grid gap-2">
          Calls to keep
          <Input
            type="number"
            min={100}
            max={2000}
            value={value || ""}
            onChange={(e) => setValue(Number(e.target.value))}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <Button
          disabled={busy || !Number.isInteger(value) || value < 100 || value > 2000 || value === limit}
          onClick={save}
        >
          {value < limit ? "Reduce history" : "Save limit"}
        </Button>
      </DialogContent>
    </Dialog>
  )
}

function Facts({ rows }: { rows: Record<string, string> }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2">
      {Object.entries(rows).map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="select-text [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function ProblemDetail({ problem, calls }: { problem: Problem; calls: readonly Call[] }) {
  const last = problem.calls[0]!
  const callers = new Map<string, number>()
  for (const call of problem.calls) callers.set(caller(call), (callers.get(caller(call)) ?? 0) + 1)
  return (
    <>
      <DetailHeader>
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{operation(problem.operation)}</h2>
        <p className="flex flex-wrap items-baseline gap-x-2 text-base">
          <strong className={problem.recovered ? "font-medium" : "font-medium text-destructive"}>
            {reason(problem.outcome)}
          </strong>
          <span className="text-muted-foreground" title={exactly(last.Started)}>
            {problem.calls.length === 1 ? "once" : problem.calls.length + " times"}, last {when(last.Started)}
          </span>
        </p>
      </DetailHeader>
      <div className="pane flex-1 space-y-5 px-4 py-3">
        <p className="text-base">
          {problem.recovered ? (
            <span className="text-success">
              Working again since <time title={exactly(problem.recovered.Started)}>{when(problem.recovered.Started)}</time>
            </span>
          ) : (
            reasons[problem.outcome]?.[1]
          )}
        </p>
        <table className="w-full text-left tabular-nums [&_td]:py-1 [&_th]:py-1 [&_th]:font-medium [&_th]:text-subtle-foreground">
          <thead>
            <tr>
              <th>Version</th>
              <th className="text-right">Failed</th>
              <th className="text-right">Completed</th>
              <th className="text-right">Last call</th>
            </tr>
          </thead>
          <tbody>
            {versions(calls, problem).map((row) => (
              <tr key={row.version}>
                <td className="font-mono select-text" title={row.version}>
                  {row.version.slice(0, 8) || "Unresolved"}
                </td>
                <td className={row.failed ? "text-right text-destructive" : "text-right text-muted-foreground"}>
                  {row.failed}
                </td>
                <td className="text-right">{row.completed}</td>
                <td className="text-right text-muted-foreground" title={exactly(row.last)}>
                  {when(row.last)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <Facts
          rows={{ Callers: [...callers].map(([name, count]) => name + (count > 1 ? " × " + count : "")).join(", ") }}
        />
        <section className="-mx-2">
          <Caption>Calls</Caption>
          {problem.calls.slice(0, 50).map((call) => (
            <button
              key={call.ID}
              type="button"
              className="hud-row w-full text-left font-normal hover:bg-muted"
              onClick={() => update({ ...clear, view: "calls", id: call.ID })}
            >
              <time className="w-16 shrink-0 tabular-nums" title={exactly(call.Started)}>
                {when(call.Started)}
              </time>
              <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{caller(call)}</span>
              <span className="text-sm text-subtle-foreground tabular-nums">{lasting(call.DurationMS)}</span>
            </button>
          ))}
        </section>
      </div>
    </>
  )
}

function CallDetail({ call, now, like }: { call: Call; now: number; like?: Problem }) {
  const { label } = outcome(call, now)
  return (
    <>
      <DetailHeader>
        <h2 className="text-lg font-semibold [overflow-wrap:anywhere]">{operation(call.Operation)}</h2>
        <p className={like ? "text-base font-medium text-destructive" : "text-base text-muted-foreground"}>{label}</p>
      </DetailHeader>
      <div className="pane flex-1 space-y-5 px-4 py-3">
        {like && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-base">
            <p>{reasons[call.Outcome]?.[1]}</p>
            <Button
              variant="outline"
              onClick={() => update({ ...clear, operation: call.Operation, outcome: call.Outcome })}
            >
              {like.calls.length === 1 ? "Open problem" : "All " + like.calls.length + " like this"}
            </Button>
          </div>
        )}
        <Facts
          rows={{
            Started: exactly(call.Started),
            Duration: call.Outcome === "started" ? "–" : lasting(call.DurationMS),
            Caller: caller(call),
            Scope: call.Scope,
            Version: call.Version || "Unresolved",
            Call: call.ID,
          }}
        />
      </div>
    </>
  )
}

function Diagnostics() {
  const frame = useFrame()
  // One moment per reading keeps the verdicts of the list and the detail consistent.
  const { data, busy, error, refresh, waiting } = useResource(async () => {
    const history = await tools.history.list()
    return { ...history, now: Date.now() }
  })
  const q = field(frame, "q"),
    id = field(frame, "id")
  const now = data?.now ?? 0
  const calls = data?.items ?? []
  const all = problems(calls, now)
  const face = field(frame, "view") === "calls" || id ? "calls" : "problems"
  const matches = (...parts: string[]) => parts.join(" ").toLowerCase().includes(q.toLowerCase())
  const found = all.filter((p) =>
    matches(p.operation, p.outcome, reason(p.outcome), ...p.calls.flatMap((c) => [c.ID, c.Caller, c.Version]))
  )
  const asked = field(frame, "operation")
  const problem = asked
    ? found.find((p) => p.operation === asked && p.outcome === field(frame, "outcome"))
    : found[0]
  const listed = calls.filter((c) =>
    matches(c.Operation, c.Outcome, outcome(c, now).label, c.ID, c.Caller, c.Interface, c.Scope, c.Version)
  )
  const call = id ? listed.find((c) => c.ID === id) : listed[0]
  const failing = all.filter((p) => !p.recovered).length
  useDescription(frame, {
    title:
      face === "calls"
        ? id && call
          ? operation(call.Operation) + " · " + outcome(call, now).label
          : "All calls"
        : asked
          ? asked + " · " + reason(field(frame, "outcome"))
          : "Problems",
  })
  const loading = busy && !data
  const nothing = loading
    ? waiting
      ? "Reading history…"
      : ""
    : face === "calls"
      ? id
        ? "This call is no longer in the history"
        : "No matching calls"
      : asked
        ? "No such problem in the history"
        : q
          ? "No matching problems"
          : "Nothing failed in the last " + calls.length + " calls"
  return (
    <Page
      id="project/diagnostics/diagnostics"
      title="Diagnostics"
      context={failing ? failing + " failing" : undefined}
      error={error}
      faces={
        <Segmented
          label="Show"
          value={face}
          options={[
            { value: "problems", label: "Problems" },
            { value: "calls", label: "All calls" },
          ]}
          onChange={(next) => update({ ...clear, view: next === "calls" ? next : null })}
        />
      }
      controls={
        <>
          <SearchField
            placeholder={face === "calls" ? "Find a call" : "Find a problem"}
            search={q}
            onSearch={(q) => update({ q: q || null, id: null, operation: null, outcome: null, view: face === "calls" ? "calls" : null }, true)}
          />
          <Refresh busy={busy} onClick={refresh} />
          {data && <Retention limit={data.limit} refresh={refresh} />}
        </>
      }
    >
      {data && face === "problems" && !all.length && !asked ? (
        <div id="quiet" className="grid flex-1 content-center justify-items-center gap-3 pb-20 text-base text-muted-foreground">
          <CircleCheck className="size-6 text-success" />
          {nothing}
        </div>
      ) : (
        <Split
          open={!!(id || asked)}
          onBack={() => update({ id: null, operation: null, outcome: null, view: face === "calls" ? "calls" : null })}
          list={
            face === "calls" ? (
              <Collection
                key="calls"
                id="calls"
                empty={nothing}
                selected={call?.ID}
                onSelect={(id) => update({ view: "calls", id })}
                items={listed.map((c) => {
                  const { label, icon: Icon } = outcome(c, now)
                  const bad = isBad(c, now)
                  return {
                    id: c.ID,
                    title: operation(c.Operation),
                    meta: [when(c.Started), caller(c), bad && label].filter(Boolean).join(" · "),
                    badge: bad ? (
                      <Icon aria-label={label} className="size-4 shrink-0 text-destructive" />
                    ) : (
                      <span className="text-xs text-subtle-foreground tabular-nums">
                        {c.Outcome === "completed" ? lasting(c.DurationMS) : label}
                      </span>
                    ),
                  }
                })}
              />
            ) : (
              <Collection
                key="problems"
                id="problems"
                empty={nothing}
                selected={problem?.key}
                onSelect={(key) => {
                  const next = found.find((p) => p.key === key)!
                  update({ operation: next.operation, outcome: next.outcome })
                }}
                items={found.map((p) => ({
                  id: p.key,
                  title: operation(p.operation),
                  meta: reason(p.outcome) + " · " + when(p.calls[0]!.Started),
                  heading: p.recovered ? "Working again" : "Failing",
                  badge: (
                    <span
                      aria-label={p.calls.length + " calls"}
                      className={
                        p.recovered
                          ? "text-sm text-subtle-foreground tabular-nums"
                          : "rounded-full bg-destructive/12 px-2 text-sm font-medium text-destructive tabular-nums"
                      }
                    >
                      {p.calls.length}
                    </span>
                  ),
                }))}
              />
            )
          }
        >
          <Detail>
            {face === "calls" && call ? (
              <CallDetail
                key={call.ID}
                call={call}
                now={now}
                like={all.find((p) => p.operation === call.Operation && p.outcome === call.Outcome && p.calls.includes(call))}
              />
            ) : face === "problems" && problem ? (
              <ProblemDetail key={problem.key} problem={problem} calls={calls} />
            ) : (
              <div className="grid justify-items-start gap-3 p-4 text-muted-foreground">
                {nothing}
                {!loading && (id || asked || q) && (
                  <Button variant="outline" onClick={() => update(clear)}>
                    All problems
                  </Button>
                )}
              </div>
            )}
          </Detail>
        </Split>
      )}
    </Page>
  )
}
mount(<Diagnostics />)
