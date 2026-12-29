// Inspect one invocation, narrow the list to related calls and manage local retention.
import { useState } from "react"
import { Activity, CircleCheck, CircleX, Clock3, History, RefreshCw, X } from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  Input,
  Workspace,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
} from "@voss/baba"
import { tools } from "../../dist/client.ts"

const categories = [
  { id: "", label: "All calls", icon: Activity },
  { id: "failed", label: "Failures", icon: CircleX },
  { id: "completed", label: "Completed", icon: CircleCheck },
  { id: "started", label: "Unconfirmed", icon: Clock3 },
]
const status = (v: string) => (v === "started" || v === "completed" ? v : "failed")
const reason = (v: string) => (v === "started" ? "Unconfirmed" : v.replaceAll("_", " "))
const stamp = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})
const clear = { id: null, q: null, status: null, operation: null, outcome: null, version: null }
const explains: Record<string, string> = {
  started: "No final result recorded. Check the source before retrying a write.",
  access_denied: "Check the caller’s grant and installed version.",
  invalid_input: "Compare the supplied fields with the tool’s help.",
  tool_changed: "The installed code changed. Check the approved version.",
  source_unavailable: "Check the selected checkout or upstream service.",
  invalid_result: "The response did not match the output contract.",
  revision_conflict: "Another edit reached the source first. Reopen the current revision before retrying.",
  snapshot_too_large: "The source exceeded the size limit.",
  tool_unavailable: "Check the selected scope and installed tools.",
  execution_failed: "The tool failed during execution. Check the implementation and source.",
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
        size="icon-sm"
        aria-label="Retention"
        title="Retention"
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

function Diagnostics() {
  const frame = useFrame()
  const { data, busy, error, refresh, waiting } = useResource(() => tools.history.list())
  const query = field(frame, "q"),
    group = field(frame, "status"),
    id = field(frame, "id")
  const filters = (["operation", "outcome", "version"] as const)
    .map((key) => ({ key, value: field(frame, key) }))
    .filter((f) => f.value)
  const rows = (data?.items ?? []).filter(
    (i) =>
      filters.every(({ key, value }) =>
        key === "operation"
          ? i.Operation === value
          : key === "outcome"
            ? i.Outcome === value
            : i.Version.startsWith(value)
      ) &&
      [i.ID, i.Operation, i.Version, i.Caller, i.Interface, i.Scope, i.Outcome]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase())
  )
  const visible = rows.filter((i) => !group || status(i.Outcome) === group)
  const item = id ? visible.find((i) => i.ID === id) : visible[0]
  const related = (data?.items ?? []).filter(
    (i) => item && i.Operation === item.Operation && i.Version === item.Version && i.Outcome === item.Outcome
  )
  useDescription(frame, {
    title:
      id && item ? item.Operation || "Unknown tool" : (categories.find((c) => c.id === group)?.label ?? "Tool history"),
  })
  return (
    <Workspace
      placeholder="Search calls"
      search={query}
      onSearch={(q) => update({ q: q || null, id: null }, true)}
      groups={[
        {
          title: "Diagnostics",
          items: categories.map((c) => ({
            ...c,
            count: c.id ? rows.filter((i) => status(i.Outcome) === c.id).length : rows.length,
          })),
        },
      ]}
      group={group}
      onGroup={(status) => update({ status: status || null, id: null })}
      error={error}
      actions={
        <>
          <Button variant="ghost" size="icon-sm" disabled={busy} onClick={refresh} title="Refresh" aria-label="Refresh">
            <RefreshCw />
          </Button>
          {data && <Retention limit={data.limit} refresh={refresh} />}
        </>
      }
      extra={
        filters.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {filters.map(({ key, value }) => (
              <Button
                variant="outline"
                size="sm"
                className="max-w-full"
                key={key}
                onClick={() => update({ [key]: null, id: null })}
              >
                <span className="truncate">{key === "version" ? value.slice(0, 10) : value}</span>
                <X />
              </Button>
            ))}
          </div>
        ) : undefined
      }
      list={
        <Collection
          id="calls"
          title="Invocations"
          action={
            filters.length > 0 ? (
              <Button variant="ghost" size="sm" onClick={() => update(clear)}>
                Clear filters
              </Button>
            ) : undefined
          }
          empty={busy ? "Reading history…" : "No matching calls"}
          selected={item?.ID}
          onSelect={(id) => update({ id })}
          items={visible.map((i) => ({
            id: i.ID,
            title: i.Operation || "Unknown tool",
            meta: stamp.format(new Date(i.Started)) + " · " + i.Interface,
            badge:
              status(i.Outcome) === "failed" ? (
                <CircleX className="size-4 shrink-0 text-destructive" />
              ) : i.Outcome === "started" ? (
                <Clock3 className="size-4 shrink-0" />
              ) : (
                <span className="text-xs tabular-nums text-muted-foreground">{i.DurationMS} ms</span>
              ),
          }))}
        />
      }
    >
      <Detail>
        {item ? (
          <>
            <DetailHeader>
              <h1 className="truncate text-base font-semibold">{item.Operation || "Unknown tool"}</h1>
            </DetailHeader>
            <div className="pane flex-1 space-y-6 p-4">
              <div>
                <p className={status(item.Outcome) === "failed" ? "font-semibold text-destructive" : "font-semibold"}>
                  {reason(item.Outcome)}
                </p>
                {explains[item.Outcome] && <p className="mt-1 text-muted-foreground">{explains[item.Outcome]}</p>}
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3">
                {Object.entries({
                  Started: new Date(item.Started).toLocaleString(),
                  Duration: item.Outcome === "started" ? "—" : item.DurationMS + " ms",
                  Interface: item.Interface,
                  Caller: item.Caller,
                  Scope: item.Scope,
                  Version: item.Version || "Unresolved",
                  Invocation: item.ID,
                }).map(([name, value]) => (
                  <div key={name} className="contents">
                    <dt className="text-muted-foreground">{name}</dt>
                    <dd className="select-text [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
              </dl>
              {item.Operation && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => update({ ...clear, operation: item.Operation })}>
                    Same operation
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => update({ ...clear, version: item.Version })}>
                    Same version
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => update({ ...clear, outcome: item.Outcome })}>
                    Same outcome
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      update({ ...clear, operation: item.Operation, version: item.Version, outcome: item.Outcome })
                    }
                  >
                    Same version and outcome · {related.length}
                  </Button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="grid justify-items-start gap-3 p-4">
            {busy
              ? waiting
                ? "Reading history…"
                : ""
              : id
                ? "Call no longer available in this view"
                : "No matching calls"}
            {!busy && (
              <Button variant="outline" onClick={() => update(clear)}>
                All calls
              </Button>
            )}
          </div>
        )}
      </Detail>
    </Workspace>
  )
}
mount(<Diagnostics />)
