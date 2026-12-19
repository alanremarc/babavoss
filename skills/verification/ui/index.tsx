// Phase 2 Verification UI — minimal Instrument aesthetic: scannable checklist, single-step inline recorder, hairlines and 2px outcome gutters

import "./styles.css"
import { useState } from "react"
import {
  CheckCircle2Icon,
  CircleAlertIcon,
  ListChecksIcon,
  PlusIcon,
  RefreshCwIcon,
  XCircleIcon,
  XIcon,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Frame,
  Header,
  Input,
  mountBabaUi,
  Sidebar,
  Textarea,
  useSurface,
} from "babavoss/ui"
import type { BrokenCase } from "../cases.ts"
import type { RunCaseRecord, StepOutcome } from "../surface.ts"

interface CaseSummary {
  readonly id: string
  readonly title: string
  readonly area: string
  readonly where: string
  readonly path: string
  readonly steps: number
}

interface RunSummary {
  readonly id: number
  readonly label: string
  readonly head: string
  readonly holds: boolean
  readonly counts: {
    readonly pass: number
    readonly fail: number
    readonly skip: number
    readonly pending: number
    readonly total: number
  }
  readonly hasAccount: boolean
}

interface ActiveRunFact extends RunSummary {
  readonly account: string
  readonly cases: readonly RunCaseRecord[]
}

function outcomeGutter(outcome: StepOutcome): string {
  if (outcome === "pass") {
    return "bg-success"
  }
  if (outcome === "fail") {
    return "bg-destructive"
  }
  if (outcome === "skip") {
    return "bg-warning"
  }

  return "bg-border-subtle"
}

function outcomeTextTone(outcome: StepOutcome): string {
  if (outcome === "pass") {
    return "text-success"
  }
  if (outcome === "fail") {
    return "text-destructive"
  }
  if (outcome === "skip") {
    return "text-warning"
  }

  return "text-subtle-foreground"
}

function VerificationApp() {
  const { view, role, offered, error, act, stealLease } = useSurface("/")
  const [creatingRun, setCreatingRun] = useState(false)
  const [runLabel, setRunLabel] = useState("")
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null)
  const [stepNote, setStepNote] = useState("")
  const [editingAccount, setEditingAccount] = useState(false)
  const [accountDraft, setAccountDraft] = useState("")

  const facts = view?.facts ?? {}
  const cases = (Array.isArray(facts.cases) ? facts.cases : []) as CaseSummary[]
  const broken = (Array.isArray(facts.broken) ? facts.broken : []) as BrokenCase[]
  const runs = (Array.isArray(facts.runs) ? facts.runs : []) as RunSummary[]
  const active = (facts.active ?? null) as ActiveRunFact | null
  const gitHead = typeof facts.gitHead === "string" ? facts.gitHead : null

  const sidebar = (
    <div className="flex flex-col gap-3 p-2">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-1.5 pt-0.5">
          <span className="text-badge font-medium text-subtle-foreground tabular-nums">
            Runs · {runs.length}
          </span>
          {offered.has("run") && (
            <Button
              size="icon-xs"
              variant="ghost"
              tip={creatingRun ? "Cancel" : "Start run"}
              onClick={() => setCreatingRun((v) => !v)}
            >
              {creatingRun ? <XIcon className="size-3" /> : <PlusIcon className="size-3" />}
            </Button>
          )}
        </div>

        {creatingRun && (
          <form
            className="flex flex-col gap-1.5 border-b border-border-subtle px-1 pb-2.5"
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCreatingRun(false)
              }
            }}
            onSubmit={(e) => {
              e.preventDefault()
              const label = runLabel.trim()
              if (!label) {
                return
              }
              void act("run", { cases: "all", label }).then((res) => {
                if (res.result.ok) {
                  setRunLabel("")
                  setCreatingRun(false)
                }
              })
            }}
          >
            <Input
              autoFocus
              value={runLabel}
              onChange={(e) => setRunLabel(e.target.value)}
              placeholder={`Run label (${cases.length} cases)…`}
              className="h-7 text-meta"
            />
            <Button size="xs" type="submit" disabled={!offered.has("run")}>
              Start run
            </Button>
          </form>
        )}

        {runs.length === 0 ? (
          <p className="px-2 py-1 text-meta text-subtle-foreground">No runs yet.</p>
        ) : (
          <Sidebar.List>
            {runs.map((r) => (
              <Sidebar.Item
                key={r.id}
                label={`#${r.id} ${r.label}`}
                active={active?.id === r.id}
                meta={`${r.counts.pass}/${r.counts.total}`}
                onClick={() => {
                  setSelectedStepKey(null)
                  void act("select_run", { id: r.id })
                }}
              />
            ))}
          </Sidebar.List>
        )}
      </div>

      <Sidebar.Section title={`Cases (${cases.length})`}>
        {cases.length === 0 ? (
          <p className="px-2 py-1 text-meta text-subtle-foreground">Sync to load verification/**.md.</p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {cases.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-meta">
                <span className="truncate text-foreground/85">{c.id}</span>
                <span className="font-mono text-badge text-subtle-foreground tabular-nums">{c.steps}s</span>
              </div>
            ))}
          </div>
        )}
      </Sidebar.Section>

      {broken.length > 0 && (
        <Sidebar.Section title={`Broken (${broken.length})`}>
          {broken.map((b) => (
            <div key={b.path} className="border-l-2 border-destructive py-1 pl-2 text-badge text-destructive">
              <div className="truncate font-mono">{b.path}</div>
              <div className="text-muted-foreground">{b.why}</div>
            </div>
          ))}
        </Sidebar.Section>
      )}
    </div>
  )

  const recordStep = (caseId: string, stepNum: number, outcome: "pass" | "fail" | "skip") => {
    const note = stepNote.trim()
    if (!active || !note) {
      return
    }
    void act("step", {
      runId: active.id,
      caseId,
      step: stepNum,
      result: outcome,
      note,
    }).then((res) => {
      if (res.result.ok) {
        setStepNote("")
        setSelectedStepKey(null)
      }
    })
  }

  return (
    <Frame.Split
      id="verification"
      sidebarTitle="Verification"
      sidebar={sidebar}
      headerNav={
        <div className="flex min-w-0 items-center gap-2">
          <ListChecksIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <Header.Title
            meta={active ? (active.holds ? `holds · ${active.head}` : `stale · ${active.head}`) : undefined}
          >
            {active ? `Run #${active.id}: ${active.label}` : "Verification"}
          </Header.Title>
        </div>
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {gitHead && <span className="font-mono text-badge text-subtle-foreground tabular-nums">{gitHead}</span>}
          <Button size="icon-xs" variant="ghost" tip="Sync cases" onClick={() => void act("sync_cases")}>
            <RefreshCwIcon className="size-3.5" aria-hidden />
          </Button>
          {role === "follower" && (
            <Button size="xs" variant="outline" onClick={stealLease}>
              Take control
            </Button>
          )}
        </div>
      }
    >
      <div className="stable-gutter flex min-h-0 flex-1 flex-col overflow-y-auto bg-background px-6 py-6">
        {error && (
          <div className="mx-auto mb-4 w-full max-w-2xl">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}

        {!active ? (
          <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-3 text-center">
            <ListChecksIcon className="size-6 text-subtle-foreground" aria-hidden />
            <p className="text-body font-medium text-foreground">No verification run</p>
            <p className="text-meta text-muted-foreground">
              Walk cases from <code className="font-mono">verification/**.md</code> and record observed output per step.
            </p>
            <div className="flex items-center gap-2">
              {cases.length > 0 && offered.has("run") ? (
                <Button size="xs" onClick={() => setCreatingRun(true)}>
                  <PlusIcon className="size-3" aria-hidden />
                  Start run ({cases.length} cases)
                </Button>
              ) : (
                <Button size="xs" variant="outline" onClick={() => void act("sync_cases")}>
                  <RefreshCwIcon className="size-3" aria-hidden />
                  Sync cases
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-7">
            {!active.holds && (
              <Alert variant="destructive">
                <CircleAlertIcon className="size-4" />
                <AlertDescription>
                  Tree has moved since run #{active.id} started on {active.head}.
                </AlertDescription>
              </Alert>
            )}

            {/* Single tabular mono readout */}
            <div className="flex flex-wrap items-center gap-2 border-b border-border-subtle pb-3 font-mono text-meta tabular-nums">
              <span className={active.counts.pass > 0 ? "text-success" : "text-subtle-foreground"}>
                {active.counts.pass} pass
              </span>
              <span aria-hidden className="text-border">·</span>
              <span className={active.counts.fail > 0 ? "text-destructive" : "text-subtle-foreground"}>
                {active.counts.fail} fail
              </span>
              <span aria-hidden className="text-border">·</span>
              <span className={active.counts.skip > 0 ? "text-warning" : "text-subtle-foreground"}>
                {active.counts.skip} skip
              </span>
              <span aria-hidden className="text-border">·</span>
              <span className="text-muted-foreground">{active.counts.pending} pending</span>
            </div>

            {active.cases.map((c) => (
              <section key={c.caseId} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 pb-1">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h2 className="truncate text-body font-semibold text-foreground">{c.title}</h2>
                    <span className="truncate font-mono text-badge text-subtle-foreground">
                      {c.caseId}
                      {c.area ? ` · ${c.area}` : ""} · {c.path}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col">
                  {c.steps.map((s) => {
                    const key = `${c.caseId}:${s.step}`
                    const isSelected = selectedStepKey === key

                    return (
                      <div key={key} className="relative border-b border-border-subtle/70 py-2.5 pl-3.5">
                        <span
                          aria-hidden
                          className={cn(
                            "absolute top-2.5 bottom-2.5 left-0 w-0.5 rounded-full",
                            outcomeGutter(s.result),
                          )}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStepKey(isSelected ? null : key)
                            setStepNote(isSelected ? "" : s.note)
                          }}
                          className="flex w-full cursor-pointer items-start justify-between gap-3 text-left outline-none"
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="text-body text-foreground">
                              <span className="mr-1.5 font-mono text-badge text-subtle-foreground tabular-nums">
                                {s.step}.
                              </span>
                              {s.act}
                            </span>
                            <span className="text-meta text-muted-foreground">Expect: {s.expect}</span>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 font-mono text-badge",
                              outcomeTextTone(s.result),
                            )}
                          >
                            {s.result}
                          </span>
                        </button>

                        {s.note && !isSelected && (
                          <pre className="mt-1.5 overflow-x-auto rounded-md bg-well px-2.5 py-1.5 font-mono text-badge whitespace-pre-wrap text-foreground/90">
                            {s.note}
                          </pre>
                        )}

                        {isSelected && (
                          <form
                            className="mt-2 flex flex-wrap items-center gap-1.5"
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setSelectedStepKey(null)
                                setStepNote("")
                              }
                            }}
                            onSubmit={(e) => {
                              e.preventDefault()
                              recordStep(c.caseId, s.step, "pass")
                            }}
                          >
                            <Input
                              autoFocus
                              value={stepNote}
                              onChange={(e) => setStepNote(e.target.value)}
                              placeholder="Observed output, HTTP status, or exit code…"
                              className="h-7 min-w-52 flex-1 font-mono text-badge"
                            />
                            <Button size="xs" type="submit">
                              <CheckCircle2Icon className="size-3" aria-hidden />
                              Pass
                            </Button>
                            <Button
                              size="xs"
                              type="button"
                              variant="destructive"
                              onClick={() => recordStep(c.caseId, s.step, "fail")}
                            >
                              <XCircleIcon className="size-3" aria-hidden />
                              Fail
                            </Button>
                            <Button
                              size="xs"
                              type="button"
                              variant="ghost"
                              onClick={() => recordStep(c.caseId, s.step, "skip")}
                            >
                              Skip
                            </Button>
                          </form>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}

            <section aria-label="Closing account" className="flex flex-col gap-2 border-t border-border-subtle pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-meta font-semibold text-muted-foreground">Closing account</span>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditingAccount((v) => !v)
                    setAccountDraft(active.account)
                  }}
                >
                  {editingAccount ? "Cancel" : active.account ? "Edit" : "Add"}
                </Button>
              </div>
              {editingAccount ? (
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!accountDraft.trim()) {
                      return
                    }
                    void act("account", { runId: active.id, text: accountDraft }).then((res) => {
                      if (res.result.ok) {
                        setEditingAccount(false)
                      }
                    })
                  }}
                >
                  <Textarea
                    autoFocus
                    rows={3}
                    value={accountDraft}
                    onChange={(e) => setAccountDraft(e.target.value)}
                    placeholder="Summarize what was proved and what was not…"
                    className="text-meta"
                  />
                  <div className="flex justify-end gap-1.5">
                    <Button size="xs" variant="ghost" type="button" onClick={() => setEditingAccount(false)}>
                      Cancel
                    </Button>
                    <Button size="xs" type="submit">
                      Save
                    </Button>
                  </div>
                </form>
              ) : active.account ? (
                <p className="text-body leading-relaxed whitespace-pre-wrap text-foreground/95">{active.account}</p>
              ) : (
                <p className="text-meta text-subtle-foreground">No closing account recorded yet.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </Frame.Split>
  )
}

export function mountVerificationUi(): void {
  mountBabaUi(VerificationApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountVerificationUi()
}
