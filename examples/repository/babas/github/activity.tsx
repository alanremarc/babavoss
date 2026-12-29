// The state of each workflow over a list of revisions. A revision opens with its message and its runs.
import { useState } from "react"
import { CircleCheck, CircleDashed, CircleMinus, CircleX, CodeXml, ExternalLink, X } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogTitle,
  Disclosure,
  Split,
  beside,
  clock,
  cn,
  day,
  exactly,
  field,
  lasting,
  update,
  useDescription,
  useResource,
  voss,
  when,
} from "@voss/baba"
import type { Frame } from "@voss/baba"
import { tools } from "../../dist/client.ts"
import {
  changes,
  delivery,
  hasFailed,
  isRunning,
  localDay,
  outcome,
  runTitle,
  verdict,
  workflowOf,
} from "./delivery.ts"
import type { Change, Commit, Run } from "./delivery.ts"

type Step = Awaited<ReturnType<typeof tools.deployment.jobs>>["jobs"][number]["steps"][number]
const github = "https://github.com/alanremarc/babavoss/"
const words = (value: string) =>
  hasFailed(value) ? "failed" : value === "success" ? "passed" : isRunning(value) ? "running" : value.replaceAll("_", " ")

function Verdict({ value, className }: { value: string; className?: string }) {
  if (!value) return null
  const [Icon, color]: [LucideIcon, string] = hasFailed(value)
    ? [CircleX, "text-destructive"]
    : value === "success"
      ? [CircleCheck, "text-success"]
      : isRunning(value)
        ? [CircleDashed, "text-selection"]
        : [CircleMinus, "text-subtle-foreground"]
  return <Icon role="img" aria-label={words(value)} className={cn("size-4 shrink-0", color, className)} />
}

function Delivery({ runs, selected }: { runs: readonly Run[]; selected?: string }) {
  return (
    <div id="delivery" role="group" aria-label="Latest runs" className="flex min-w-0 flex-wrap gap-1">
      {delivery(runs).map(({ id, label, run, passed }) => (
        <button
          key={id}
          type="button"
          disabled={!run}
          aria-pressed={!!run && String(run.id) === selected}
          title={run && runTitle(run) + " · " + exactly(run.created_at)}
          className="flex h-8 min-w-0 items-center gap-2 rounded-full bg-muted px-3 enabled:hover:bg-accent aria-pressed:bg-accent pointer-coarse:h-10"
          onClick={() => run && update({ commit: run.head_sha, run: String(run.id), q: null, author: null, day: null })}
        >
          {run ? <Verdict value={outcome(run)} /> : <CircleMinus className="size-4 text-subtle-foreground" />}
          <span className="text-base font-medium">{label}</span>
          <span
            className={cn(
              "truncate text-muted-foreground tabular-nums",
              run && outcome(run) === "success" && "max-[681px]:hidden"
            )}
          >
            {!run ? "no runs" : words(outcome(run)) + " " + when(run.created_at)}
            {passed && <span className="max-[941px]:hidden">, passed {when(passed.created_at)}</span>}
          </span>
        </button>
      ))}
    </div>
  )
}

const span = 28
function Pulse({ commits, read, selected }: { commits: readonly Commit[]; read: number; selected: string }) {
  const days = Array.from({ length: span }, (_, i) => {
    const date = new Date(read)
    date.setDate(date.getDate() - (span - 1 - i))
    return date
  })
  const counts = new Map<string, number>()
  for (const { commit } of commits) {
    const key = localDay(commit.committer.date)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const peak = Math.max(1, ...days.map((date) => counts.get(localDay(date.getTime())) ?? 0))
  // The sample ends at a hundred commits. Days before its last one are unknown, not empty.
  const last = commits.length >= 100 ? localDay(commits.at(-1)!.commit.committer.date) : ""
  return (
    <div
      id="chart"
      role="group"
      aria-label="Commits by day"
      className="ml-auto flex h-8 w-60 max-w-full items-end gap-px max-[681px]:hidden"
    >
      {days.map((date) => {
        const key = localDay(date.getTime())
        const count = counts.get(key) ?? 0
        const label = day(date.getTime()) + " · " + count + (count === 1 ? " commit" : " commits")
        return (
          <button
            key={key}
            type="button"
            disabled={!count}
            title={key < last ? day(date.getTime()) + " · outside the latest 100 commits" : label}
            aria-label={label}
            aria-pressed={selected === key}
            className="group flex h-full min-w-0 flex-1 items-end"
            onClick={() => update({ day: selected === key ? null : key, commit: null, run: null })}
          >
            <span
              className={cn(
                "bar-value w-full rounded-full",
                !count
                  ? "bg-border"
                  : selected === key
                    ? "bg-selection"
                    : "bg-subtle-foreground/60 group-hover:bg-selection"
              )}
              style={{ height: count ? Math.max(12, (count / peak) * 100) + "%" : "2px" }}
            />
          </button>
        )
      })}
    </div>
  )
}

function StepLine({ step }: { step: Step }) {
  const spent = Date.parse(step.completed_at) - Date.parse(step.started_at)
  return (
    <>
      <Verdict value={outcome(step)} className="size-3.5" />
      <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">{step.name}</span>
      <span className="text-xs text-subtle-foreground tabular-nums">
        {spent > 0 && lasting(spent)}
      </span>
    </>
  )
}

function Jobs({ run, read }: { run: Run; read: number }) {
  const { data, error, waiting } = useResource(() => tools.deployment.jobs({ id: run.id }), run.id + "/" + read)
  return (
    <div id="jobs" className="mb-2 ml-3 border-l border-border-subtle pl-3">
      {error && (
        <p role="alert" className="py-1 text-destructive">
          Couldn’t read the jobs of this run
        </p>
      )}
      {!data && !error && <p className="h-8 py-2 text-muted-foreground">{waiting && "Reading jobs…"}</p>}
      {data?.jobs.length === 0 && <p className="py-2 text-muted-foreground">No jobs yet</p>}
      {data?.jobs.map((job) => (
        <Disclosure key={job.id} title={<StepLine step={job} />} open={hasFailed(outcome(job))}>
          {job.steps.map((step, i) => (
            <div
              key={i}
              className={cn(
                "flex items-center gap-2 py-1 pr-2 pl-7",
                hasFailed(outcome(step)) ? "font-medium" : "text-muted-foreground"
              )}
            >
              <StepLine step={step} />
            </div>
          ))}
        </Disclosure>
      ))}
    </div>
  )
}

function Definition({ run }: { run: Run }) {
  const [open, setOpen] = useState(false)
  const source = useResource(() => tools.deployment.workflows())
  const id = workflowOf(run)?.id
  const text = id && source.data?.[id]
  return (
    <>
      <Button
        id="stageFile"
        variant="ghost"
        size="icon-sm"
        className="size-7 text-muted-foreground pointer-coarse:size-10"
        aria-label="Workflow file"
        hint="Workflow file"
        disabled={!text}
        onClick={() => setOpen(true)}
      >
        <CodeXml className="size-3.5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent id="workflow" aria-describedby={undefined} className="sm:max-w-2xl">
          <DialogTitle>{run.path}</DialogTitle>
          <pre className="pane max-h-[66dvh] whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</pre>
          <Button id="close" variant="outline" className="justify-self-end" onClick={() => setOpen(false)}>
            Close
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Outside({ href, label }: { href: string; label: string }) {
  return (
    <Button
      asChild
      variant="ghost"
      size="icon-sm"
      className="size-7 text-muted-foreground pointer-coarse:size-10"
      aria-label={label}
      hint={label}
    >
      <a href={href} target="_blank" rel="noopener noreferrer">
        <ExternalLink className="size-3.5" />
      </a>
    </Button>
  )
}

function Revision({ change, run, read }: { change: Change; run?: Run; read: number }) {
  return (
    <>
      <DetailHeader>
        <h2 id="title" className="text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
          {change.title}
        </h2>
        <div className="flex min-w-0 items-center gap-1 text-muted-foreground">
          <code className="select-text">{change.sha.slice(0, 7)}</code>
          {change.author ? (
            <Button
              id="by"
              variant="ghost"
              className="font-normal"
              hint={"Commits by " + change.author}
              onClick={() => update({ author: change.author, commit: null, run: null })}
            >
              {change.author}
            </Button>
          ) : (
            <span className="px-2">{change.branch}</span>
          )}
          <time className="min-w-0 flex-1 truncate">{exactly(change.at)}</time>
          <Outside href={github + "commit/" + change.sha} label="Open commit on GitHub" />
        </div>
      </DetailHeader>
      <div className="pane flex-1 px-4 py-3">
        {change.body && (
          <p className="mb-4 text-base leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
            {change.body}
          </p>
        )}
        <section id="runs" aria-label="Runs">
          {change.runs.map((r) => {
            const open = r.id === run?.id
            return (
              <div key={r.id}>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-expanded={open}
                    className={cn(
                      "flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-full px-3 text-left hover:bg-muted",
                      open && "bg-muted"
                    )}
                    onClick={() => update({ commit: change.sha, run: open ? null : String(r.id) })}
                  >
                    <Verdict value={outcome(r)} />
                    <span className="text-base font-medium">{runTitle(r)}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{words(outcome(r))}</span>
                    <time className="shrink-0 text-subtle-foreground tabular-nums" title={exactly(r.created_at)}>
                      {when(r.created_at)}
                    </time>
                  </button>
                  {open && <Definition run={r} />}
                  <Outside href={github + "actions/runs/" + r.id} label={"Open " + runTitle(r) + " on GitHub"} />
                </div>
                {open && <Jobs run={r} read={read} />}
              </div>
            )
          })}
          {!change.runs.length && <p className="text-muted-foreground">No runs among the latest 50</p>}
        </section>
      </div>
    </>
  )
}

function Filters({ frame }: { frame: Frame }) {
  return (
    <span id="filters" className="flex min-w-0 gap-1">
      {["author", "day"].map((key) => {
        const value = field(frame, key)
        return (
          value && (
            <Button
              key={key}
              size="sm"
              variant="outline"
              className="min-w-0"
              aria-label={"Clear " + key}
              hint={"Clear " + key}
              onClick={() => update({ [key]: null, commit: null, run: null })}
            >
              <span className="truncate">{key === "day" ? day(value + "T00:00") : value}</span>
              <X />
            </Button>
          )
        )
      })}
      <Button
        id="failed"
        size="sm"
        variant="outline"
        aria-pressed={!!field(frame, "result")}
        className="aria-pressed:bg-accent"
        onClick={() => update({ result: field(frame, "result") ? null : "failure", commit: null, run: null })}
      >
        Failed
      </Button>
    </span>
  )
}

export function Activity({
  frame,
  data,
  busy,
  waiting,
}: {
  frame: Frame
  data?: { commits: Commit[]; runs: Run[]; read: number }
  busy: boolean
  waiting: boolean
}) {
  const q = field(frame, "q").toLowerCase(),
    author = field(frame, "author"),
    date = field(frame, "day"),
    result = field(frame, "result"),
    sha = field(frame, "commit"),
    runID = field(frame, "run")
  const all = changes(data?.commits ?? [], data?.runs ?? [])
  const list = all.filter(
    (c) =>
      (!author || c.author === author) &&
      (!date || localDay(c.at) === date) &&
      (!result || verdict(c.runs) === result) &&
      [c.sha, c.title, c.body, c.author, c.branch, ...c.runs.map(runTitle)].join(" ").toLowerCase().includes(q)
  )
  // A linked revision opens whatever the list is narrowed to.
  const change = sha
    ? all.find((c) => c.sha.startsWith(sha))
    : runID
      ? all.find((c) => c.runs.some((r) => String(r.id) === runID))
      : list[0]
  const run = runID
    ? change?.runs.find((r) => String(r.id) === runID)
    : change?.runs.find((r) => (result ? outcome(r) === result : hasFailed(outcome(r))))
  const failing = delivery(data?.runs ?? []).filter((w) => w.run && hasFailed(outcome(w.run)))
  useDescription(frame, {
    title:
      runID && run
        ? runTitle(run) + " · " + words(outcome(run))
        : sha && change
          ? change.title
          : [result && "Failed runs", author, date].filter(Boolean).join(" · ") || "Activity",
    attention: failing.map(({ id, label, run }) => ({
      key: id,
      reason: label + " failed " + when(run!.created_at),
      url: "./github?commit=" + run!.head_sha + "&run=" + run!.id,
    })),
  })
  const nothing = busy && !data ? (waiting ? "Reading GitHub…" : "") : "No matching commits"
  return (
    <>
      <div className={cn("flex shrink-0 items-center gap-3", beside)}>
        <Delivery runs={data?.runs ?? []} selected={run && String(run.id)} />
        {data && <Pulse commits={data.commits} read={data.read} selected={date} />}
      </div>
      <Split
        open={!!(sha || runID)}
        onBack={() => update({ commit: null, run: null })}
        list={
          <Collection
            id="list"
            title="Commits"
            action={<Filters frame={frame} />}
            empty={nothing}
            selected={change?.sha}
            onSelect={(commit) => update({ commit, run: null })}
            menu={(sha) => [
              {
                label: "Open on GitHub",
                icon: ExternalLink,
                run: () => window.open(github + "commit/" + sha, "_blank", "noopener,noreferrer"),
              },
            ]}
            items={list.map((c) => ({
              id: c.sha,
              title: c.title,
              meta: [clock(c.at), c.author || c.branch, c.sha.slice(0, 7)].join(" · "),
              heading: day(c.at),
              badge: <Verdict value={verdict(c.runs)} />,
            }))}
          />
        }
      >
        <Detail>
          {change ? (
            <Revision key={change.sha} change={change} run={run} read={data!.read} />
          ) : (
            <div className="grid justify-items-start gap-3 p-4 text-muted-foreground">
              {nothing && (sha || runID) && data ? "Outside the latest 100 commits and 50 runs" : nothing}
              {data && (
                <Button variant="outline" onClick={() => void voss.open("./github")}>
                  All activity
                </Button>
              )}
            </div>
          )}
        </Detail>
      </Split>
    </>
  )
}
