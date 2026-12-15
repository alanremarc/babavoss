// Verification page: proof read at three magnifications. At rest, the runs, one line each with its lamp, how far it was
// walked and whether it still holds, and the suite as a quiet count. One step in, a run as its cases, each a row of its
// steps' lamps. One more, a step: what was expected beside what was seen. A case reads as its Markdown. Agents start runs
// and record steps through `baba`; the page draws, and the person reads and drills.
import { useDeferredValue, useEffect, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, ListChecks } from "lucide-react"
import { Button, Content, Frame, Header, cn, useInspector } from "babavoss/kit"
import { matchRoute, useLive, useTab } from "babavoss/ui"
import { Inline, Lamp, LIT, WORD, ago, useNow, type Result, type Walked } from "./parts.tsx"

type Brief = { at: string; n: number; label: string; walked: Walked; holds: boolean | null; done: number; steps: number; passed: number; failed: number; by: string; t: number }
type Listed = { at: string; id: string; title: string; where: "shared" | "local"; area: string; steps: number }
type Broken = { path: string; why: string }
type Root = { runs: Brief[]; cases: Listed[]; broken: Broken[] }
type Recorded = { result: Exclude<Result, "">; note: string; by: string; t: number }
type Step = { at: string; k: number; act: string; expect: string; result: Result; note: string; by: string; t: number; rewritten: number }
type Run = Brief & { tree: string; report: { text: string; by: string; t: number } | null; cases: { at: string; id: string; title: string; path: string; steps: Step[] }[] }
type StepView = Omit<Step, "at"> & { run: number; label: string; holds: boolean | null; case: string; title: string; of: number; was: Recorded[] }
type CaseView = Listed & { path: string; covers: string; body: string; runs: Brief[] }

const STANDING: Record<Walked, string> = { open: "Open", failed: "Failed", passed: "Passed" }
const nameOf = (run: { n: number; label: string }) => run.label || `Run ${run.n}`

/** Whether a run still holds, said only where it does not: a stale run is the one thing a quiet row may carry. */
const Stale = ({ holds, long }: { holds: boolean | null; long?: boolean }) =>
  holds === false ? (
    <span className="shrink-0 font-sans text-meta text-warning" title="The tree moved after this run started: it proves nothing about the tree now">
      {long ? "Stale: the tree moved since this run started" : "stale"}
    </span>
  ) : null

/** At rest: every run, newest first, one line each. */
function Runs({ runs }: { runs: Brief[] }) {
  const { navigate } = useTab()
  const now = useNow(30_000)

  if (runs.length === 0)
    return (
      <Content.Empty icon={<ListChecks />} title="No run yet">
        An agent starts one on the tree as it stands, with the cases it walks.
      </Content.Empty>
    )

  return (
    <Content.Prose wide>
      <div className="flex flex-col">
        {[...runs].reverse().map((run) => (
          <Content.Row
            key={run.n}
            quiet
            onClick={() => navigate(run.at)}
            leading={<Lamp result={LIT[run.walked]} />}
            title={
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 truncate">
                  <Inline text={nameOf(run)} />
                </span>
                <Stale holds={run.holds} />
              </span>
            }
            meta={
              <span className="flex items-center gap-3">
                <span>
                  {run.done} of {run.steps}
                </span>
                <span className="w-6 text-right">{ago(run.t, now)}</span>
              </span>
            }
          />
        ))}
      </div>
    </Content.Prose>
  )
}

/** One step in: a run as its cases, each a row of its steps' lamps; a lamp opens its step. */
function RunPage({ n }: { n: string }) {
  const { navigate } = useTab()
  const now = useNow(30_000)
  const { view: run } = useLive<Run>(`/runs/${n}`)

  if (!run || String(run.n) !== n) return <Content.Empty title={`No run ${n}`}>It is not among this project's runs.</Content.Empty>

  return (
    <Content.Prose wide>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-meta text-muted-foreground">
        <span className={cn("font-medium", run.walked === "failed" ? "text-destructive" : run.walked === "passed" ? "text-success" : "text-foreground")}>
          {STANDING[run.walked]}
        </span>
        <span className="tabular-nums">
          {run.done} of {run.steps} steps
        </span>
        <span>
          by {run.by} · {ago(run.t, now)}
        </span>
        {run.tree && <span className="font-mono">{run.tree.slice(0, 7)}</span>}
        <Stale holds={run.holds} long />
      </div>
      <div className="flex flex-col">
        {run.cases.map((walk) => {
          const first = walk.steps.find((s) => s.result === "fail") ?? walk.steps.find((s) => !s.result) ?? walk.steps[0]!

          return (
            <div key={walk.id} className="flex min-h-9 items-center gap-3 rounded-md px-2 py-1 hover:bg-foreground/[0.04]">
              <button type="button" onClick={() => navigate(first.at)} className="min-w-0 flex-1 truncate text-left text-body text-foreground">
                <Inline text={walk.title} />
              </button>
              <span className="flex shrink-0 flex-wrap justify-end gap-1">
                {walk.steps.map((s) => (
                  <button
                    key={s.k}
                    type="button"
                    title={`Step ${s.k}: ${WORD[s.result]}${s.rewritten ? `, rewritten ${s.rewritten}×` : ""}`}
                    aria-label={`${walk.id} step ${s.k}: ${WORD[s.result]}${s.rewritten ? `, rewritten ${s.rewritten} times` : ""}`}
                    onClick={() => navigate(s.at)}
                    className="relative rounded-full outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Lamp result={s.result} />
                    {s.rewritten > 0 && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-warning ring-1 ring-background" />}
                  </button>
                ))}
              </span>
            </div>
          )
        })}
      </div>
      {run.report ? (
        <section className="mt-4 border-t border-border/60 px-2 pt-4">
          <h2 className="mb-2 text-meta font-medium text-muted-foreground">
            The verifier's account <span className="font-normal text-muted-foreground/70">· {run.report.by}</span>
          </h2>
          <Content.Markdown text={run.report.text} />
        </section>
      ) : (
        <p className="mt-4 px-2 text-meta text-muted-foreground/70">No account yet.</p>
      )}
    </Content.Prose>
  )
}

/** A column of a step: a quiet name over what it holds. */
const Column = ({ name, children }: { name: string; children: ReactNode }) => (
  <section className="min-w-0">
    <h2 className="mb-1.5 text-meta font-medium text-muted-foreground">{name}</h2>
    {children}
  </section>
)

/** One more: a step, what was expected beside what was seen. ← and → step through the case. */
function StepPage({ at, step }: { at: string; step: StepView | undefined }) {
  const now = useNow(30_000)

  if (!step) return <Content.Empty title="No such step">The run does not walk it.</Content.Empty>

  return (
    <Content.Prose wide key={at}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 text-meta text-muted-foreground">
        <Lamp result={step.result} size="size-4" />
        <span className="font-medium text-foreground capitalize">{WORD[step.result]}</span>
        {step.by && (
          <span>
            by {step.by} · {ago(step.t, now)}
          </span>
        )}
        {step.rewritten > 0 && (
          <span className="text-warning" title="Recorded again: what it replaced is kept below">
            rewritten {step.rewritten === 1 ? "once" : `${step.rewritten}×`}
          </span>
        )}
        <Stale holds={step.holds} long />
      </div>
      <div className="px-2">
        <Content.Markdown text={step.act} />
      </div>
      <div className="grid gap-x-8 gap-y-5 border-t border-border/60 px-2 pt-4 @2xl:grid-cols-2">
        <Column name="Expected">
          <Content.Markdown text={step.expect} />
        </Column>
        <Column name="Seen">
          {step.note ? (
            <pre className="max-h-96 overflow-auto rounded-md bg-foreground/[0.04] px-3 py-2 font-mono text-meta leading-5 whitespace-pre-wrap text-foreground/85">{step.note}</pre>
          ) : (
            <p className="text-body text-muted-foreground/70">Nothing yet: the step is not walked.</p>
          )}
        </Column>
      </div>
      {step.was.length > 0 && (
        <section className="mt-5 border-t border-border/60 px-2 pt-4">
          <h2 className="mb-2 text-meta font-medium text-muted-foreground">Recorded before, and replaced</h2>
          <div className="flex flex-col gap-3">
            {[...step.was].reverse().map((it, i) => (
              <div key={i} className="min-w-0">
                <div className="mb-1 flex items-center gap-2 text-meta text-muted-foreground">
                  <Lamp result={it.result} size="size-3.5" />
                  <span className="capitalize">{WORD[it.result]}</span>
                  <span>
                    by {it.by} · {ago(it.t, now)}
                  </span>
                </div>
                <pre className="max-h-48 overflow-auto rounded-md bg-foreground/[0.03] px-3 py-2 font-mono text-meta leading-5 whitespace-pre-wrap text-muted-foreground">{it.note}</pre>
              </div>
            ))}
          </div>
        </section>
      )}
    </Content.Prose>
  )
}

/** The suite: the cases kept in the repository, and the files that are not one, with why. */
function Suite({ root }: { root: Root | undefined }) {
  const { navigate } = useTab()
  const groups: [string, Listed[]][] = [
    ["Shared · verification/", (root?.cases ?? []).filter((c) => c.where === "shared")],
    ["This worktree · .local/verification/", (root?.cases ?? []).filter((c) => c.where === "local")],
  ]

  if (!root?.cases.length && !root?.broken.length)
    return (
      <Content.Empty icon={<ListChecks />} title="No case yet">
        A case is a Markdown file under verification/ or .local/verification/.
      </Content.Empty>
    )

  return (
    <Content.Prose wide>
      {root.broken.length > 0 && (
        <section>
          <h2 className="mb-1 px-2 text-meta font-medium text-warning">Broken · {root.broken.length}</h2>
          {root.broken.map((it) => (
            <Content.Row key={it.path} quiet title={<span className="font-mono text-meta">{it.path}</span>} subtitle={it.why} />
          ))}
        </section>
      )}
      {groups.map(
        ([name, cases]) =>
          cases.length > 0 && (
            <section key={name}>
              <h2 className="mb-1 px-2 text-meta font-medium text-muted-foreground">
                {name} <span className="font-normal text-muted-foreground/60 tabular-nums">{cases.length}</span>
              </h2>
              {cases.map((c) => (
                <Content.Row key={c.id} quiet onClick={() => navigate(c.at)} title={<Inline text={c.title} />} meta={`${c.steps} ${c.steps === 1 ? "step" : "steps"}`} />
              ))}
            </section>
          ),
      )}
    </Content.Prose>
  )
}

/** A case as written. */
function CasePage({ id }: { id: string }) {
  const { view: c } = useLive<CaseView>(`/cases/${id}`)

  if (!c || c.id !== id) return <Content.Empty title={`No case ${id}`}>It was edited away on disk, or the address names nothing.</Content.Empty>

  return (
    <Content.Prose>
      <p className="font-mono text-meta text-muted-foreground">{c.path}</p>
      <Content.Markdown text={c.body.replace(/^# .*\n+/, "")} />
    </Content.Prose>
  )
}

export default function VerificationSurface() {
  const { address, route, navigate } = useTab()
  // The page drawn follows the route once its first read lands: until then the page before stays, never a blank frame.
  const shown = useDeferredValue(route)
  const { view: root } = useLive<Root>("/")
  const at = matchRoute(shown, "/runs/:n/:case/:k")
  const n = at?.n ?? matchRoute(shown, "/runs/:n")?.n
  const id = matchRoute(shown, "/cases/:id")?.id
  const suite = shown === "/cases"
  const { view: step } = useLive<StepView>(at ? shown : "/")
  const brief = root?.runs.find((run) => String(run.n) === n)
  const kase = id ? root?.cases.find((c) => c.id === id) : undefined
  const near = at && step && "of" in step ? { previous: step.k > 1 ? `/runs/${at.n}/${at.case}/${step.k - 1}` : undefined, next: step.k < step.of ? `/runs/${at.n}/${at.case}/${step.k + 1}` : undefined } : undefined
  const count = root?.cases.length ?? 0

  useEffect(() => {
    if (!near) return

    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, [contenteditable]")) return
      if (event.key === "ArrowLeft" && near.previous) navigate(near.previous)
      else if (event.key === "ArrowRight" && near.next) navigate(near.next)
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [near?.previous, near?.next, navigate])

  useInspector(
    {
      id: "verification-runs",
      name: "Verification",
      slot: "frame/sheet",
      ...(brief && brief.walked !== "open" ? { status: brief.walked === "failed" ? ("error" as const) : brief.holds === false ? ("warn" as const) : ("ok" as const) } : {}),
      summary: brief ? `${nameOf(brief)} · ${STANDING[brief.walked]} · ${brief.done} of ${brief.steps} steps` : `${root?.runs.length ?? 0} runs · ${count} cases`,
      facts: { runs: root?.runs.length ?? 0, cases: count, broken: root?.broken.length ?? 0 },
      controls: [{ id: "suite", kind: "action", label: "Show the suite" }],
    },
    (control) => control === "suite" && navigate("/cases"),
  )

  const crumbs: [string, string][] = [["Verification", "/"]]
  let title: ReactNode = <Header.Title>Verification</Header.Title>
  let body: ReactNode = <Runs runs={root?.runs ?? []} />

  if (n) {
    if (at) crumbs.push([brief ? nameOf(brief) : `Run ${n}`, `/runs/${n}`])
    title = at ? (
      <Header.Title meta={step && "of" in step ? `${step.k} of ${step.of}` : undefined}>
        <Inline text={step && "title" in step ? step.title : (at.case ?? "")} />
      </Header.Title>
    ) : (
      <Header.Title meta={`#${n}`}>{brief ? <Inline text={nameOf(brief)} /> : `Run ${n}`}</Header.Title>
    )
    body = at ? <StepPage at={shown} step={step && "of" in step ? step : undefined} /> : <RunPage n={n} />
  } else if (suite || id) {
    if (id) crumbs.push(["Suite", "/cases"])
    title = id ? (
      <Header.Title meta={kase ? undefined : id}>{kase ? <Inline text={kase.title} /> : id}</Header.Title>
    ) : (
      <Header.Title meta={String(count)}>Suite</Header.Title>
    )
    body = id ? <CasePage id={id} /> : <Suite root={root} />
  }

  return (
    <Frame.Sheet
      headerLabel="Verification"
      headerNav={
        <>
          {shown !== "/" &&
            crumbs.map(([label, to], i) => (
              <span key={to} className={i < crumbs.length - 1 ? "hidden sm:contents" : "contents"}>
                <Header.Crumb label={<Inline text={label} />} onClick={() => navigate(to)} />
              </span>
            ))}
          {title}
        </>
      }
      headerTools={
        <>
          {near && (
            <>
              <Button variant="ghost" size="icon-sm" tip="Previous step (←)" disabled={!near.previous} onClick={() => near.previous && navigate(near.previous)}>
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-sm" tip="Next step (→)" disabled={!near.next} onClick={() => near.next && navigate(near.next)}>
                <ChevronRight />
              </Button>
            </>
          )}
          {shown === "/" && (
            <Button variant="ghost" size="sm" className="font-normal text-muted-foreground" onClick={() => navigate("/cases")}>
              <span className="tabular-nums">{count}</span> {count === 1 ? "case" : "cases"}
              {(root?.broken.length ?? 0) > 0 && <span className="text-warning tabular-nums">· {root!.broken.length} broken</span>}
            </Button>
          )}
          <Header.Copy uri={`${address}${shown === "/" ? "" : shown}`} />
        </>
      }
    >
      {body}
    </Frame.Sheet>
  )
}
