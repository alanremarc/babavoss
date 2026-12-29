// Browse the checkout's workflows and their sampled GitHub runs, jobs and steps.
import { useState } from "react"
import {
  CircleCheck,
  Clock3,
  CodeXml,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  Pin,
  Rocket,
  Workflow,
  X,
} from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogTitle,
  Disclosure,
  Footer,
  Picker,
  Refresh,
  Status,
  Workspace,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
  voss,
} from "@voss/baba"

interface Outcome {
  name: string
  conclusion?: string | null
  status: string
}
interface Run extends Outcome {
  id: number
  run_number: number
  path: string
  head_sha: string
  head_branch: string
  display_title: string
  created_at: string
  event: string
  html_url?: string
}
interface Step extends Outcome {
  started_at?: string
  completed_at?: string
}
interface Job extends Step {
  id: number
  steps?: Step[]
}
const workflows = [
  { id: "all", label: "All workflows", icon: Layers },
  { id: "release", label: "Release", icon: Rocket },
  { id: "ci", label: "Checks", icon: CircleCheck },
  { id: "site", label: "Pages", icon: Workflow },
]
const stamp = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
const outcome = (r: Outcome) => r.conclusion || r.status
const workflow = (run: Run) => workflows.find((w) => run.path === ".github/workflows/" + w.id + ".yml")?.id
const openRun = (run: string) => update({ run })

function StepLine({ step }: { step: Step }) {
  const duration = Math.round((Date.parse(step.completed_at ?? "") - Date.parse(step.started_at ?? "")) / 1000)
  return (
    <>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{step.name}</span>
      <time className="mr-3 hidden text-xs font-normal tabular-nums text-muted-foreground sm:block">
        {duration >= 0
          ? duration < 60
            ? duration + "s"
            : Math.floor(duration / 60) + "m " + (duration % 60) + "s"
          : "–"}
      </time>
      <span className="w-20">
        <Status value={outcome(step)} />
      </span>
    </>
  )
}
function Jobs({ id, revision }: { id: number; revision: number }) {
  const { data, busy, waiting, error } = useResource(
    () => voss.host.read<{ jobs: Job[] }>("jobs", id),
    id + "/" + revision
  )
  return (
    <section id="jobs" aria-live="polite" aria-busy={busy}>
      <h2 className="mb-2 font-semibold">
        Jobs <span className="ml-1 text-xs text-muted-foreground">{data?.jobs.length}</span>
      </h2>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {waiting && !data && <p className="text-muted-foreground">Reading jobs…</p>}
      {data?.jobs.length === 0 && <p>No jobs yet</p>}
      {data?.jobs.map((job) => (
        <Disclosure key={job.id} title={<StepLine step={job} />} open={outcome(job) === "failure"}>
          {job.steps?.map((step, i) => (
            <div
              key={i}
              className={
                "flex items-center gap-2 px-1 py-1.5 " +
                (outcome(step) === "failure" ? "text-destructive" : "text-muted-foreground")
              }
            >
              <span className="w-3.5 text-right text-xs tabular-nums">{i + 1}</span>
              <StepLine step={step} />
            </div>
          ))}
        </Disclosure>
      ))}
    </section>
  )
}

function Deployment() {
  const frame = useFrame()
  const [showFile, setShowFile] = useState(false)
  const [revision, setRevision] = useState(0)
  const source = useResource(() => voss.host.read<Record<string, string>>("workflows"))
  const history = useResource(() => voss.host.read<{ workflow_runs: Run[] }>("runs"))
  const runs = history.data?.workflow_runs ?? []
  const commit = field(frame, "commit"),
    filter = field(frame, "result"),
    q = field(frame, "q"),
    selectedID = field(frame, "run")
  const initial = commit ? "all" : "release",
    stage = field(frame, "stage") || initial
  const filtered = runs.filter(
    (r) =>
      (!commit || r.head_sha === commit) &&
      (!filter || outcome(r) === filter) &&
      [r.display_title, r.head_branch, r.head_sha, r.run_number, r.name]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase())
  )
  const forStage = (id: string) => filtered.filter((r) => id === "all" || workflow(r) === id)
  const items = forStage(stage)
  const run = selectedID ? items.find((r) => String(r.id) === selectedID) : items[0]
  const file = stage === "all" && run ? workflow(run) : stage
  const definition = file && Object.hasOwn(source.data ?? {}, file) ? source.data?.[file] : undefined
  const meta = run ? [run.head_branch, run.event, new Date(run.created_at).toLocaleString()].join(" · ") : ""
  const identity = run ? run.name + " #" + run.run_number : "Run"
  const missing =
    history.busy && !history.data
      ? history.waiting
        ? "Reading runs…"
        : ""
      : selectedID
        ? "Pinned run unavailable"
        : "No matching runs"
  const group = workflows.find((w) => w.id === stage)?.label || "Unknown workflow"
  const title =
    selectedID && run
      ? identity
      : commit
        ? "Runs · " + commit.slice(0, 7)
        : [group, filter, q].filter(Boolean).join(" · ")
  useDescription(frame, { title })
  const fileButton = (mobile: boolean) => (
    <Button
      variant="ghost"
      hint="Workflow file"
      aria-label="Workflow file"
      id={mobile ? "mobileFile" : "stageFile"}
      className={mobile ? "min-[941px]:hidden" : "mt-2 w-full justify-start font-mono"}
      disabled={!definition}
      onClick={() => setShowFile(true)}
    >
      <CodeXml />
      {!mobile && (definition ? file + ".yml" : "Workflow file")}
    </Button>
  )
  return (
    <Workspace
      placeholder="Search runs, branches and commits"
      search={q}
      onSearch={(q) => update({ q: q || null, run: null }, true)}
      group={stage}
      onGroup={(id) => update({ stage: id === initial ? null : id, run: null })}
      navID="stages"
      pickerID="stage"
      groups={[
        {
          title: "Workflows",
          items: workflows.map((w) => {
            const rows = forStage(w.id)
            return { ...w, count: rows.length, status: rows[0] ? outcome(rows[0]) : undefined }
          }),
        },
      ]}
      actions={
        <>
          {commit && (
            <Button
              variant="outline"
              hint="Clear commit filter"
              onClick={() => update({ commit: null, stage: "all", run: null })}
            >
              <X />
              {commit.slice(0, 7)}
            </Button>
          )}
          <Button
            id="github"
            variant="ghost"
            className="hidden lg:inline-flex"
            onClick={() => voss.open("./github")}
          >
            <GitBranch />
            Repository pulse
          </Button>
          {fileButton(true)}
          <Refresh
            busy={history.busy || source.busy}
            onClick={() => {
              history.refresh()
              source.refresh()
              setRevision((n) => n + 1)
            }}
          />
        </>
      }
      error={history.error || source.error}
      extra={fileButton(false)}
      list={
        <Collection
          title={"Runs · " + items.length}
          id="runs"
          selected={String(run?.id ?? "")}
          onSelect={openRun}
          menu={(id) => {
            const target = items.find((r) => String(r.id) === id)!
            return [
              { label: "Pin run #" + target.run_number, icon: Pin, run: () => openRun(id) },
              {
                label: "Open commit",
                icon: GitCommitHorizontal,
                run: () =>
                  void voss.open(
                    "./github?tab=commits&commit=" + encodeURIComponent(target.head_sha)
                  ),
              },
              {
                label: "Open on GitHub",
                icon: ExternalLink,
                run: () =>
                  window.open(
                    "https://github.com/alanremarc/babavoss/actions/runs/" + id,
                    "_blank",
                    "noopener,noreferrer"
                  ),
              },
            ]
          }}
          empty={missing}
          items={items.map((r) => ({
            id: String(r.id),
            title: r.name + " #" + r.run_number,
            label: r.name + " #" + r.run_number + " · " + r.display_title + " · " + outcome(r),
            meta: r.head_sha.slice(0, 7) + " · " + stamp.format(new Date(r.created_at)),
            badge: <Status value={outcome(r)} />,
          }))}
          action={
            <Picker
              aria-label="Run result"
              id="result"
              className="max-w-[65%]"
              value={filter}
              onChange={(e) => update({ result: e.target.value || null, run: null })}
            >
              <option value="">All outcomes</option>
              {["failure", "success", "in_progress", "cancelled", "queued"].map((s) => (
                <option key={s} value={s}>
                  {s.replaceAll("_", " ")}
                </option>
              ))}
            </Picker>
          }
          mobile={
            <Picker
              id="runPicker"
              aria-label="Workflow run"
              className="mt-1 w-full min-[681px]:hidden"
              value={run?.id ?? ""}
              disabled={!items.length}
              onChange={(e) => openRun(e.target.value)}
            >
              <option value="" disabled>
                {items.length ? "Select run" : "No matching runs"}
              </option>
              {items.map((r) => (
                <option key={r.id} value={r.id}>
                  #{r.run_number} · {outcome(r)} · {r.head_sha.slice(0, 7)} · {stamp.format(new Date(r.created_at))}
                </option>
              ))}
            </Picker>
          }
        />
      }
    >
      <Detail id="run">
        <DetailHeader>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{identity}</strong>
            {run && <Status value={outcome(run)} />}
            <span className="flex-1 text-xs text-muted-foreground">{selectedID ? "Pinned" : run ? "Latest" : ""}</span>
            <Button
              id="pin"
              variant="outline"
              disabled={!selectedID && !run}
              onClick={() => update({ run: selectedID ? null : String(run?.id) })}
            >
              {selectedID ? (
                <>
                  <Clock3 />
                  Follow latest
                </>
              ) : (
                <>
                  <Pin />
                  Pin run {run && "#" + run.run_number}
                </>
              )}
            </Button>
          </div>
          <h1 className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]" id="title">
            {run?.display_title || missing}
          </h1>
          {run && (
            <div className="flex min-w-0 items-center gap-2">
              <Button
                id="commit"
                variant="ghost"
                className="font-mono"
                hint="Open commit in Repository pulse"
                onClick={() =>
                  voss.open("./github?tab=commits&commit=" + encodeURIComponent(run.head_sha))
                }
              >
                <GitCommitHorizontal />
                {run.head_sha.slice(0, 7)}
              </Button>
              <span className="truncate text-xs text-muted-foreground" title={meta}>
                {meta}
              </span>
            </div>
          )}
        </DetailHeader>
        <div key={run?.id} className="pane flex-1 p-4">
          {run && <Jobs id={run.id} revision={revision} />}
        </div>
        <Footer>
          <span className="flex-1 truncate">alanremarc / babavoss · {runs.length} latest runs</span>
          {run && (
            <Button variant="ghost" size="sm" asChild>
              <a
                href={"https://github.com/alanremarc/babavoss/actions/runs/" + run.id}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink />
                GitHub
              </a>
            </Button>
          )}
        </Footer>
        <Dialog open={showFile} onOpenChange={setShowFile}>
          <DialogContent id="workflow" aria-describedby={undefined} className="sm:max-w-2xl">
            <DialogTitle>.github/workflows/{file}.yml</DialogTitle>
            <pre className="pane max-h-[66dvh] whitespace-pre-wrap [overflow-wrap:anywhere]">{definition}</pre>
            <Button id="close" variant="outline" className="justify-self-end" onClick={() => setShowFile(false)}>
              Close
            </Button>
          </DialogContent>
        </Dialog>
      </Detail>
    </Workspace>
  )
}
mount(<Deployment />)
