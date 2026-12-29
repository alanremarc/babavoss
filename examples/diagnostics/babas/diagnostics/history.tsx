// Every call Voss mediated, one call in detail, and how many calls to keep.
import { useState } from "react"
import { History } from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Split,
  exactly,
  lasting,
  update,
  when,
} from "@voss/baba"
import { tools } from "../../dist/client.ts"
import { isBad } from "./calls.ts"
import type { Call, Problem } from "./calls.ts"
import { caller, operation, outcome, reasons } from "./wording.ts"

export function Retention({ limit, refresh }: { limit: number; refresh: () => void }) {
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
              onClick={() =>
                update({
                  view: null,
                  id: null,
                  q: null,
                  problem: null,
                  operation: call.Operation,
                  outcome: call.Outcome,
                })
              }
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

interface HistoryProps {
  calls: readonly Call[]
  problems: readonly Problem[]
  now: number
  id: string
  search: string
  loading: string | false
}
export function VossCalls({ calls, problems, now, id, search, loading }: HistoryProps) {
  const listed = calls.filter((c) =>
    [c.Operation, c.Outcome, outcome(c, now).label, c.ID, c.Caller, c.Interface, c.Scope, c.Version]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase())
  )
  const call = id ? listed.find((c) => c.ID === id) : listed[0]
  const nothing = loading === false ? (id ? "This call is no longer in the history" : "No matching calls") : loading
  return (
    <Split
      open={!!id}
      onBack={() => update({ id: null })}
      list={
        <Collection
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
      }
    >
      <Detail>
        {call ? (
          <CallDetail key={call.ID} call={call} now={now} like={problems.find((p) => p.calls.includes(call))} />
        ) : (
          <div className="grid justify-items-start gap-3 p-4 text-muted-foreground">
            {nothing}
            {loading === false && (id || search) && (
              <Button variant="outline" onClick={() => update({ id: null, q: null })}>
                All calls
              </Button>
            )}
          </div>
        )}
      </Detail>
    </Split>
  )
}
