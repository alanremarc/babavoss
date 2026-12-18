// Phase 2 Verification UI built with Baba Voss UI kit (Frame.Split, shadcn, Tailwind v4 tokens)

import "./styles.css"
import { useState } from "react"
import { CheckCircle2Icon, CircleAlertIcon, ListChecksIcon, PlayIcon, RefreshCwIcon, XCircleIcon } from "lucide-react"
import {
  Alert,
  AlertDescription,
  Badge,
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
  readonly counts: { readonly pass: number; readonly fail: number; readonly skip: number; readonly pending: number; readonly total: number }
  readonly hasAccount: boolean
}

interface ActiveRunFact extends RunSummary {
  readonly account: string
  readonly cases: readonly RunCaseRecord[]
}

function outcomeStyle(outcome: StepOutcome): string {
  if (outcome === "pass") {
    return "border-success/40 bg-success/10 text-success"
  }
  if (outcome === "fail") {
    return "border-destructive/40 bg-destructive/10 text-destructive"
  }
  if (outcome === "skip") {
    return "border-warning/40 bg-warning/10 text-warning"
  }

  return "border-border bg-muted text-muted-foreground"
}

function VerificationApp() {
  const { view, gen, role, offered, error, act, stealLease } = useSurface("/")
  const [runLabel, setRunLabel] = useState("")
  const [stepNotes, setStepNotes] = useState<Record<string, string>>({})
  const [accountDraft, setAccountDraft] = useState("")

  const facts = view?.facts ?? {}
  const cases = (Array.isArray(facts.cases) ? facts.cases : []) as CaseSummary[]
  const broken = (Array.isArray(facts.broken) ? facts.broken : []) as BrokenCase[]
  const runs = (Array.isArray(facts.runs) ? facts.runs : []) as RunSummary[]
  const active = (facts.active ?? null) as ActiveRunFact | null
  const gitHead = typeof facts.gitHead === "string" ? facts.gitHead : null

  const sidebar = (
    <div className="flex flex-col gap-3 p-2">
      <form
        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
        onSubmit={(e) => {
          e.preventDefault()
          const label = runLabel.trim()

          if (!label) {
            return
          }
          void act("run", { cases: "all", label }).then((res) => {
            if (res.result.ok) {
              setRunLabel("")
            }
          })
        }}
      >
        <Input
          value={runLabel}
          onChange={(e) => setRunLabel(e.target.value)}
          placeholder="New live run label…"
          className="h-7 text-meta"
        />
        <Button size="xs" type="submit" disabled={!offered.has("run")}>
          <PlayIcon className="size-3" aria-hidden />
          Start run ({cases.length} cases)
        </Button>
      </form>

      <Sidebar.Section title={`Runs (${runs.length})`}>
        {runs.length === 0 ? (
          <p className="px-2 py-1 text-meta text-muted-foreground">No runs yet.</p>
        ) : (
          <Sidebar.List>
            {runs.map((r) => (
              <Sidebar.Item
                key={r.id}
                label={`#${r.id} ${r.label}`}
                active={active?.id === r.id}
                meta={`${r.counts.pass}/${r.counts.total}`}
                onClick={() => void act("select_run", { id: r.id })}
              />
            ))}
          </Sidebar.List>
        )}
      </Sidebar.Section>

      <Sidebar.Section title={`Cases (${cases.length})`}>
        {cases.length === 0 ? (
          <p className="px-2 py-1 text-meta text-muted-foreground">Click Sync cases to read verification/**.md.</p>
        ) : (
          <div className="flex flex-col gap-1">
            {cases.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 text-meta">
                <span className="truncate text-foreground">{c.id}</span>
                <span className="font-mono text-badge text-muted-foreground tabular-nums">{c.steps}s</span>
              </div>
            ))}
          </div>
        )}
      </Sidebar.Section>

      {broken.length > 0 && (
        <Sidebar.Section title={`Broken (${broken.length})`}>
          {broken.map((b) => (
            <div key={b.path} className="rounded-md border border-destructive/30 bg-destructive/10 p-2 text-badge text-destructive">
              <div className="font-mono">{b.path}</div>
              <div>{b.why}</div>
            </div>
          ))}
        </Sidebar.Section>
      )}
    </div>
  )

  return (
    <Frame.Split
      id="verification"
      sidebarTitle="Verification"
      sidebar={sidebar}
      headerNav={
        <div className="flex items-center gap-2">
          <ListChecksIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <Header.Title>{active ? `Run #${active.id}: ${active.label}` : "Verification Suite"}</Header.Title>
          {active && (
            <Badge variant={active.holds ? "secondary" : "destructive"} className="text-badge">
              {active.holds ? `holds · ${active.head}` : `stale · ${active.head}`}
            </Badge>
          )}
        </div>
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {gitHead && <Badge variant="outline" className="font-mono text-badge">{gitHead}</Badge>}
          <Button size="xs" variant="outline" onClick={() => void act("sync_cases")}>
            <RefreshCwIcon className="size-3" aria-hidden />
            Sync cases
          </Button>
          {role === "follower" && (
            <Button size="xs" variant="outline" onClick={stealLease}>
              Take control
            </Button>
          )}
          <span className="font-mono text-badge text-muted-foreground tabular-nums">gen {gen}</span>
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!active ? (
          <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-3 text-center">
            <ListChecksIcon className="size-6 text-muted-foreground/70" aria-hidden />
            <p className="text-body font-medium text-foreground">Live verification workbench</p>
            <p className="text-meta text-muted-foreground">
              Sync cases from <code>verification/**.md</code> or <code>.local/verification/**.md</code>, start a run, and record verbatim observed output against each step&apos;s Expect line.
            </p>
            <Button size="sm" variant="outline" onClick={() => void act("sync_cases")}>
              <RefreshCwIcon className="size-3.5" aria-hidden />
              Sync cases from workspace
            </Button>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
            {!active.holds && (
              <Alert variant="destructive">
                <CircleAlertIcon className="size-4" />
                <AlertDescription>
                  Tree has moved since run #{active.id} started on {active.head}. Start a new run to prove the current tree.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3.5 text-meta">
              <Badge variant="outline" className="border-success/40 bg-success/10 font-mono text-success tabular-nums">
                {active.counts.pass} pass
              </Badge>
              <Badge variant="outline" className="border-destructive/40 bg-destructive/10 font-mono text-destructive tabular-nums">
                {active.counts.fail} fail
              </Badge>
              <Badge variant="outline" className="border-warning/40 bg-warning/10 font-mono text-warning tabular-nums">
                {active.counts.skip} skip
              </Badge>
              <Badge variant="outline" className="font-mono text-muted-foreground tabular-nums">
                {active.counts.pending} pending
              </Badge>
            </div>

            {active.cases.map((c) => (
              <div key={c.caseId} className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-body font-semibold text-foreground">{c.title}</h2>
                    <span className="font-mono text-badge text-muted-foreground">
                      {c.caseId} · {c.path}
                    </span>
                  </div>
                  {c.area && <Badge variant="secondary" className="text-badge">{c.area}</Badge>}
                </div>

                <div className="flex flex-col gap-2">
                  {c.steps.map((s) => {
                    const key = `${c.caseId}:${s.step}`

                    return (
                      <div key={key} className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/70 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="text-body text-foreground">
                              <span className="mr-1.5 font-mono text-badge text-muted-foreground">{s.step}.</span>
                              {s.act}
                            </div>
                            <div className="text-meta text-muted-foreground">
                              <strong className="font-medium text-foreground/85">Expect:</strong> {s.expect}
                            </div>
                          </div>
                          <Badge variant="outline" className={cn("shrink-0 text-badge", outcomeStyle(s.result))}>
                            {s.result}
                          </Badge>
                        </div>

                        {s.note && (
                          <pre className="overflow-x-auto rounded-md bg-muted/60 px-2.5 py-1.5 font-mono text-badge whitespace-pre-wrap text-foreground/90">
                            {s.note}
                          </pre>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Input
                            value={stepNotes[key] ?? ""}
                            onChange={(e) => setStepNotes((cur) => ({ ...cur, [key]: e.target.value }))}
                            placeholder="Verbatim command output, HTTP status, or exit code…"
                            className="h-7 min-w-52 flex-1 font-mono text-badge"
                          />
                          {(["pass", "fail", "skip"] as const).map((outcome) => (
                            <Button
                              key={outcome}
                              size="xs"
                              variant={outcome === "fail" ? "destructive" : outcome === "pass" ? "default" : "outline"}
                              onClick={() => {
                                const note = (stepNotes[key] ?? "").trim()

                                if (!note) {
                                  return
                                }
                                void act("step", {
                                  runId: active.id,
                                  caseId: c.caseId,
                                  step: s.step,
                                  result: outcome,
                                  note,
                                }).then((res) => {
                                  if (res.result.ok) {
                                    setStepNotes((cur) => ({ ...cur, [key]: "" }))
                                  }
                                })
                              }}
                            >
                              {outcome === "pass" && <CheckCircle2Icon className="size-3" aria-hidden />}
                              {outcome === "fail" && <XCircleIcon className="size-3" aria-hidden />}
                              {outcome}
                            </Button>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">Closing account</span>
              {active.account && <p className="text-body whitespace-pre-wrap text-foreground">{active.account}</p>}
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!accountDraft.trim()) {
                    return
                  }
                  void act("account", { runId: active.id, text: accountDraft }).then((res) => {
                    if (res.result.ok) {
                      setAccountDraft("")
                    }
                  })
                }}
              >
                <Textarea
                  rows={2}
                  value={accountDraft}
                  onChange={(e) => setAccountDraft(e.target.value)}
                  placeholder="Summarize what was proved, what was not proved, and which tree it belongs to…"
                  className="text-meta"
                />
                <div className="flex justify-end">
                  <Button size="xs" type="submit" variant="outline">
                    Save account
                  </Button>
                </div>
              </form>
            </div>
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
