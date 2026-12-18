// Phase 2 Review UI built with Baba Voss UI kit (Frame.Split, shadcn, Tailwind v4 tokens)

import "./styles.css"
import { useState } from "react"
import { CheckCircle2Icon, GitBranchIcon, PlusIcon, ScaleIcon, ShieldAlertIcon } from "lucide-react"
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sidebar,
  Textarea,
  useSurface,
} from "babavoss/ui"
import type { Finding, ReviewStanding, ScoredPerspective, Severity } from "../score.ts"

interface ReviewListItem {
  readonly id: number
  readonly title: string
  readonly base: string
  readonly head: string
  readonly standing: ReviewStanding
  readonly openFindings: number
  readonly totalFindings: number
}

interface ActiveReviewFact {
  readonly id: number
  readonly title: string
  readonly base: string
  readonly head: string
  readonly account: string
  readonly standing: ReviewStanding
  readonly perspectives: readonly ScoredPerspective[]
  readonly findings: readonly Finding[]
}

function severityTone(sev: Severity): string {
  if (sev === "blocker") {
    return "border-destructive/40 bg-destructive/10 text-destructive"
  }
  if (sev === "should") {
    return "border-warning/40 bg-warning/10 text-warning"
  }

  return "border-border bg-muted text-muted-foreground"
}

function ReviewApp() {
  const { view, gen, role, offered, error, act, stealLease } = useSurface("/")
  const [newTitle, setNewTitle] = useState("")
  const [newPerspectives, setNewPerspectives] = useState("security,cleanliness,testing,lean")
  const [filterPerspective, setFilterPerspective] = useState<string>("all")
  const [accountDraft, setAccountDraft] = useState("")
  const [findingPerspective, setFindingPerspective] = useState("security")
  const [findingSeverity, setFindingSeverity] = useState<Severity>("should")
  const [findingWhere, setFindingWhere] = useState("")
  const [findingSummary, setFindingSummary] = useState("")
  const [signNotes, setSignNotes] = useState<Record<string, string>>({})
  const [answerDrafts, setAnswerDrafts] = useState<Record<number, string>>({})

  const facts = view?.facts ?? {}
  const reviews = (Array.isArray(facts.reviews) ? facts.reviews : []) as ReviewListItem[]
  const active = (facts.active ?? null) as ActiveReviewFact | null
  const gitHead = typeof facts.gitHead === "string" ? facts.gitHead : null
  const gitBranch = typeof facts.gitBranch === "string" ? facts.gitBranch : null
  const rule = typeof facts.rule === "string" ? facts.rule : ""

  const visibleFindings = active
    ? active.findings.filter((f) => filterPerspective === "all" || f.perspective === filterPerspective)
    : []

  const sidebar = (
    <div className="flex flex-col gap-3 p-2">
      <form
        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
        onSubmit={(e) => {
          e.preventDefault()
          const trimmed = newTitle.trim()

          if (!trimmed) {
            return
          }
          void act("open_review", { title: trimmed, perspectives: newPerspectives }).then((res) => {
            if (res.result.ok) {
              setNewTitle("")
            }
          })
        }}
      >
        <Input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="New change review…"
          className="h-7 text-meta"
        />
        <Input
          value={newPerspectives}
          onChange={(e) => setNewPerspectives(e.target.value)}
          placeholder="security,cleanliness,testing,lean"
          className="h-7 font-mono text-badge"
        />
        <Button size="xs" type="submit" disabled={!offered.has("open_review")}>
          <PlusIcon className="size-3" aria-hidden />
          Open review
        </Button>
      </form>

      <Sidebar.Section title={`Reviews (${reviews.length})`}>
        {reviews.length === 0 ? (
          <p className="px-2 py-2 text-meta text-muted-foreground">No reviews opened yet.</p>
        ) : (
          <Sidebar.List>
            {reviews.map((r) => (
              <Sidebar.Item
                key={r.id}
                label={`#${r.id} ${r.title}`}
                active={active?.id === r.id}
                meta={r.standing.complete ? String(r.standing.score) : `${r.standing.signed}/${r.standing.of}`}
                onClick={() => {
                  setFilterPerspective("all")
                  void act("select_review", { id: r.id })
                }}
              />
            ))}
          </Sidebar.List>
        )}
      </Sidebar.Section>
    </div>
  )

  return (
    <Frame.Split
      id="review"
      sidebarTitle="Reviews"
      sidebar={sidebar}
      headerNav={
        <div className="flex items-center gap-2">
          <ScaleIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <Header.Title>{active ? `#${active.id} ${active.title}` : "Review"}</Header.Title>
          {active && (
            <Badge
              variant={active.standing.complete ? "default" : "outline"}
              className="font-mono text-badge tabular-nums"
            >
              {active.standing.complete ? `Score ${active.standing.score}/100` : active.standing.said}
            </Badge>
          )}
        </div>
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {gitHead && (
            <Badge variant="secondary" className="gap-1 font-mono text-badge">
              <GitBranchIcon className="size-3" aria-hidden />
              {gitBranch ?? "HEAD"} · {gitHead}
            </Badge>
          )}
          <Button size="xs" variant="outline" onClick={() => void act("sync_git")}>
            Sync git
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
          <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-2 text-center">
            <ScaleIcon className="size-6 text-muted-foreground/70" aria-hidden />
            <p className="text-body font-medium text-foreground">No review open</p>
            <p className="text-meta text-muted-foreground">{rule}</p>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
            {/* Standing + rule summary */}
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-title font-semibold text-foreground tabular-nums">
                    {active.standing.complete ? `${active.standing.score} / 100` : "Incomplete"}
                  </span>
                  <span className="text-meta text-muted-foreground">{active.standing.said}</span>
                </div>
                <span className="font-mono text-badge text-muted-foreground">
                  base {active.base} · head {active.head}
                </span>
              </div>
              <p className="text-meta text-muted-foreground">{rule}</p>
            </div>

            {/* Perspectives grid */}
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {active.perspectives.map((p) => (
                <div
                  key={p.name}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-xl border bg-card p-3.5 transition-colors",
                    filterPerspective === p.name ? "border-primary ring-1 ring-primary/30" : "border-border",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="cursor-pointer text-left text-body font-semibold text-foreground hover:underline"
                      onClick={() => setFilterPerspective(filterPerspective === p.name ? "all" : p.name)}
                    >
                      {p.name}
                    </button>
                    <div className="flex items-center gap-1.5">
                      {p.stale && (
                        <Badge variant="destructive" className="text-badge">
                          stale
                        </Badge>
                      )}
                      <Badge variant={p.signed && !p.stale ? "default" : "outline"} className="font-mono text-badge tabular-nums">
                        {p.score === null ? "unsigned" : `${p.score}`}
                      </Badge>
                    </div>
                  </div>
                  <p className="text-meta text-muted-foreground">{p.framing}</p>
                  <div className="font-mono text-badge text-muted-foreground">{p.sum}</div>
                  {p.signature && (
                    <div className="rounded-md bg-muted/60 px-2.5 py-1.5 text-meta text-foreground/90">
                      <span className="font-medium">{p.signature.by}</span> on{" "}
                      <code className="font-mono text-badge">{p.signature.head}</code>: {p.signature.note}
                    </div>
                  )}
                  <form
                    className="flex gap-1.5 pt-1"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const note = (signNotes[p.name] ?? "").trim()

                      if (!note) {
                        return
                      }
                      void act("sign", { id: active.id, perspective: p.name, note }).then((res) => {
                        if (res.result.ok) {
                          setSignNotes((cur) => ({ ...cur, [p.name]: "" }))
                        }
                      })
                    }}
                  >
                    <Input
                      value={signNotes[p.name] ?? ""}
                      onChange={(e) => setSignNotes((cur) => ({ ...cur, [p.name]: e.target.value }))}
                      placeholder={`Sign ${p.name} — what you read…`}
                      className="h-7 flex-1 text-meta"
                    />
                    <Button size="xs" type="submit" variant={p.signed ? "outline" : "default"}>
                      <CheckCircle2Icon className="size-3" aria-hidden />
                      Sign
                    </Button>
                  </form>
                </div>
              ))}
            </div>

            {/* Builder Account */}
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">Builder account</span>
              {active.account && <p className="text-body whitespace-pre-wrap text-foreground">{active.account}</p>}
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!accountDraft.trim()) {
                    return
                  }
                  void act("account", { id: active.id, text: accountDraft }).then((res) => {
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
                  placeholder="Explain what changed, why, and what was verified…"
                  className="text-meta"
                />
                <div className="flex justify-end">
                  <Button size="xs" type="submit" variant="outline">
                    Update account
                  </Button>
                </div>
              </form>
            </div>

            {/* Record a Finding */}
            <form
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4"
              onSubmit={(e) => {
                e.preventDefault()
                if (!findingWhere.trim() || !findingSummary.trim()) {
                  return
                }
                void act("finding", {
                  id: active.id,
                  perspective: findingPerspective,
                  severity: findingSeverity,
                  where: findingWhere,
                  summary: findingSummary,
                }).then((res) => {
                  if (res.result.ok) {
                    setFindingWhere("")
                    setFindingSummary("")
                  }
                })
              }}
            >
              <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">Record finding</span>
              <div className="flex flex-wrap gap-2">
                <Select value={findingPerspective} onValueChange={setFindingPerspective}>
                  <SelectTrigger className="h-8 w-40 text-meta">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {active.perspectives.map((p) => (
                      <SelectItem key={p.name} value={p.name}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={findingSeverity} onValueChange={(v) => setFindingSeverity(v as Severity)}>
                  <SelectTrigger className="h-8 w-32 text-meta">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="blocker">blocker (−40)</SelectItem>
                    <SelectItem value="should">should (−10)</SelectItem>
                    <SelectItem value="note">note (−2)</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={findingWhere}
                  onChange={(e) => setFindingWhere(e.target.value)}
                  placeholder="file.ts:42"
                  className="h-8 min-w-44 flex-1 font-mono text-meta"
                />
              </div>
              <div className="flex gap-2">
                <Input
                  value={findingSummary}
                  onChange={(e) => setFindingSummary(e.target.value)}
                  placeholder="Concrete evidence-backed finding…"
                  className="h-8 flex-1 text-meta"
                />
                <Button size="sm" type="submit">
                  <ShieldAlertIcon className="size-3.5" aria-hidden />
                  Add
                </Button>
              </div>
            </form>

            {/* Findings List */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Findings ({visibleFindings.length})
                  {filterPerspective !== "all" ? ` · ${filterPerspective}` : ""}
                </span>
                {filterPerspective !== "all" && (
                  <Button size="xs" variant="ghost" onClick={() => setFilterPerspective("all")}>
                    Show all
                  </Button>
                )}
              </div>

              {visibleFindings.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-4 text-center text-meta text-muted-foreground">
                  No findings recorded yet.
                </p>
              ) : (
                visibleFindings.map((f) => (
                  <div key={f.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-badge text-muted-foreground">#{f.id}</span>
                        <Badge variant="outline" className={cn("text-badge", severityTone(f.severity))}>
                          {f.severity}
                        </Badge>
                        <Badge variant="secondary" className="text-badge">
                          {f.perspective}
                        </Badge>
                        <code className="font-mono text-badge text-muted-foreground">{f.where}</code>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={f.state === "closed" ? "default" : "outline"} className="text-badge">
                          {f.state}
                        </Badge>
                        {f.state !== "closed" ? (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => void act("resolve", { id: active.id, finding: f.id, state: "closed" })}
                          >
                            Close
                          </Button>
                        ) : (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void act("resolve", { id: active.id, finding: f.id, state: "open" })}
                          >
                            Reopen
                          </Button>
                        )}
                      </div>
                    </div>
                    <p className="text-body text-foreground">{f.summary}</p>
                    {f.answer && (
                      <div className="rounded-md bg-muted/60 px-2.5 py-1.5 text-meta text-foreground/90">
                        <span className="font-medium">{f.answer.by}:</span> {f.answer.text}
                      </div>
                    )}
                    {f.state !== "closed" && (
                      <div className="flex gap-1.5 pt-1">
                        <Input
                          value={answerDrafts[f.id] ?? ""}
                          onChange={(e) => setAnswerDrafts((cur) => ({ ...cur, [f.id]: e.target.value }))}
                          placeholder="Builder answer…"
                          className="h-7 flex-1 text-meta"
                        />
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            const text = (answerDrafts[f.id] ?? "").trim()

                            if (text) {
                              void act("answer", { id: active.id, finding: f.id, state: "fixed", text }).then((r) => {
                                if (r.result.ok) {
                                  setAnswerDrafts((cur) => ({ ...cur, [f.id]: "" }))
                                }
                              })
                            }
                          }}
                        >
                          Mark fixed
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => {
                            const text = (answerDrafts[f.id] ?? "").trim()

                            if (text) {
                              void act("answer", { id: active.id, finding: f.id, state: "disputed", text }).then((r) => {
                                if (r.result.ok) {
                                  setAnswerDrafts((cur) => ({ ...cur, [f.id]: "" }))
                                }
                              })
                            }
                          }}
                        >
                          Dispute
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </Frame.Split>
  )
}

export function mountReviewUi(): void {
  mountBabaUi(ReviewApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountReviewUi()
}
