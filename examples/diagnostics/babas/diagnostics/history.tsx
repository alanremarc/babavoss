// Every call Voss mediated by day, one call in detail, and how many calls to keep.
import { useState } from "react"
import { History } from "lucide-react"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Facts,
  Field,
  Input,
  Row,
  Rows,
  SearchField,
  Section,
  Text,
  clock,
  day,
  exactly,
  lasting,
  update,
} from "voss"
import { tools } from "../../dist/client.ts"
import { isBad } from "./calls.ts"
import type { Call, Problem } from "./calls.ts"
import { caller, count, operation, outcome, reason, reasons } from "./wording.ts"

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
        size="icon"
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
        <Field label="Calls to keep">
          <Input
            type="number"
            min={100}
            max={2000}
            value={value || ""}
            onChange={(e) => setValue(Number(e.target.value))}
          />
        </Field>
        {error && (
          <Text role="alert" tone="danger">
            {error}
          </Text>
        )}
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

export function CallFacts({ call, like }: { call: Call; like?: Problem }) {
  return (
    <>
      {reasons[call.Outcome] && (
        <Section>
          <Text>{reasons[call.Outcome]![1]}</Text>
        </Section>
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
      {like && (
        <Rows title="Problem">
          <Row
            id={like.key}
            title={reason(like.outcome)}
            detail={operation(like.operation)}
            value={count(like.calls.length, "call")}
            onOpen={() => update({ id: null, operation: like.operation, outcome: like.outcome, show: null })}
          />
        </Rows>
      )}
    </>
  )
}

const first = 30
export function VossCalls({
  calls,
  now,
  q,
  all,
  onMore,
  empty,
}: {
  calls: readonly Call[]
  now: number
  q: string
  all: boolean
  onMore: () => void
  empty: string
}) {
  const matching = calls.filter((c) =>
    [c.Operation, c.Outcome, outcome(c, now), c.ID, c.Caller, c.Interface, c.Scope, c.Version]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase())
  )
  const listed = all ? matching : matching.slice(0, first)
  const days = [...Map.groupBy(listed, (c) => day(c.Started))]
  return (
    <>
      <Section>
        <SearchField placeholder="Find a call" search={q} onSearch={(next) => update({ q: next || null }, true)} />
      </Section>
      {!days.length && <Rows empty={empty} />}
      {days.map(([name, some], i) => (
        <Rows
          key={name}
          title={name}
          more={i === days.length - 1 ? matching.length - listed.length : 0}
          onMore={onMore}
        >
          {some.map((c) => (
            <Row
              key={c.ID}
              id={c.ID}
              title={operation(c.Operation)}
              detail={caller(c)}
              value={
                isBad(c, now) ? (
                  <Text as="span" tone="danger">
                    {outcome(c, now)}
                  </Text>
                ) : (
                  clock(c.Started)
                )
              }
              onOpen={() => update({ id: c.ID })}
            />
          ))}
        </Rows>
      ))}
    </>
  )
}
