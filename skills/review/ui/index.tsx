// Phase 2 Review UI — minimal Instrument aesthetic: read-first, act-on-demand, hairlines and 2px severity gutters

import "./styles.css"
import { useEffect, useMemo, useRef, useState } from "react"
import type { ViewSnapshot } from "babavoss/contracts"
import {
  CheckCircle2Icon,
  ChevronsUpDownIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshCwIcon,
  ScaleIcon,
  XIcon,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  mountBabaUi,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  useSurface,
} from "babavoss/ui"
import { UI_ROUTE } from "../routes.ts"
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

function severityGutter(sev: Severity): string {
  if (sev === "blocker") {
    return "bg-destructive"
  }
  if (sev === "should") {
    return "bg-warning"
  }

  return "bg-border"
}

function ReviewApp() {
  const surface = useSurface(UI_ROUTE)
  const { role, error, act, stealLease, refresh } = surface
  // The host also sends this tab the read an agent just took. The UI keeps its own read and asks for it again.
  const ownView = useRef<ViewSnapshot | null>(null)
  if (surface.view?.route === UI_ROUTE) {
    ownView.current = surface.view
  }
  const view = ownView.current
  const foreign = surface.view !== null && surface.view.route !== UI_ROUTE
  useEffect(() => {
    if (foreign) {
      void refresh()
    }
  }, [foreign, surface.view, refresh])
  const offered = useMemo(() => new Set((view?.handles ?? []).map((h) => h.name)), [view])
  const [creatingReview, setCreatingReview] = useState(false)
  const [newTitle, setNewTitle] = useState("")
  const [newPerspectives, setNewPerspectives] = useState("security,cleanliness,testing,lean")
  const [filterPerspective, setFilterPerspective] = useState<string>("all")
  const [signingPerspective, setSigningPerspective] = useState<string | null>(null)
  const [signNote, setSignNote] = useState("")
  const [editingAccount, setEditingAccount] = useState(false)
  const [accountDraft, setAccountDraft] = useState("")
  const [addingFinding, setAddingFinding] = useState(false)
  const [findingPerspective, setFindingPerspective] = useState("security")
  const [findingSeverity, setFindingSeverity] = useState<Severity>("should")
  const [findingWhere, setFindingWhere] = useState("")
  const [findingSummary, setFindingSummary] = useState("")
  const [answeringFindingId, setAnsweringFindingId] = useState<number | null>(null)
  const [answerDraft, setAnswerDraft] = useState("")

  const facts = view?.facts ?? {}
  const reviews = (Array.isArray(facts.reviews) ? facts.reviews : []) as ReviewListItem[]
  const active = (facts.active ?? null) as ActiveReviewFact | null
  const gitHead = typeof facts.gitHead === "string" ? facts.gitHead : null
  const gitBranch = typeof facts.gitBranch === "string" ? facts.gitBranch : null
  const rule = typeof facts.rule === "string" ? facts.rule : ""

  const selectedPerspective =
    active && filterPerspective !== "all"
      ? active.perspectives.find((p) => p.name === filterPerspective) ?? null
      : null
  const visibleFindings = active
    ? active.findings.filter((f) => filterPerspective === "all" || f.perspective === filterPerspective)
    : []

  return (
    <>
      <div className="stable-gutter flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-background px-6 py-6">
        {error && (
          <div className="mx-auto mb-4 w-full max-w-2xl">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </div>
        )}

        {!active ? (
          <div className="mx-auto my-auto flex w-full max-w-sm flex-col gap-5">
            <div className="flex flex-col items-center gap-2 text-center">
              <ScaleIcon className="size-6 text-subtle-foreground" aria-hidden />
              <h1 className="text-title font-semibold text-foreground">Review</h1>
              {rule && <p className="text-meta text-muted-foreground">{rule}</p>}
            </div>

            {offered.has("open_review") && (
              <form
                className="flex flex-col gap-2"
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
                  placeholder="Review title…"
                  className="h-8 text-body"
                />
                <Input
                  value={newPerspectives}
                  onChange={(e) => setNewPerspectives(e.target.value)}
                  placeholder="security,cleanliness,testing,lean"
                  className="h-7 font-mono text-badge"
                />
                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void act("sync_git")}
                  >
                    <RefreshCwIcon className="size-3" aria-hidden />
                    Sync git
                  </Button>
                  <Button size="xs" type="submit" disabled={!newTitle.trim()}>
                    Open review
                  </Button>
                </div>
              </form>
            )}

            {reviews.length > 0 && (
              <div className="flex flex-col gap-1 border-t border-border-subtle pt-4">
                <span className="px-2 pb-1 text-badge font-medium text-subtle-foreground">
                  Existing reviews
                </span>
                {reviews.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setFilterPerspective("all")
                      setSigningPerspective(null)
                      setAnsweringFindingId(null)
                      void act("select_review", { id: r.id })
                    }}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-meta text-foreground/90 transition-colors hover:bg-accent"
                  >
                    <span className="min-w-0 truncate">#{r.id} {r.title}</span>
                    <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
                      {r.standing.complete ? `${r.standing.score}/100` : `${r.standing.signed}/${r.standing.of}`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-7">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <ScaleIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <h1 className="truncate text-title font-semibold text-foreground">
                  #{active.id} {active.title}
                </h1>
                {reviews.length > 1 && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon-xs" variant="ghost" tip="Switch review">
                        <ChevronsUpDownIcon className="size-3.5" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="min-w-56">
                      {reviews.map((r) => (
                        <DropdownMenuItem
                          key={r.id}
                          onSelect={() => {
                            setFilterPerspective("all")
                            setSigningPerspective(null)
                            setAnsweringFindingId(null)
                            void act("select_review", { id: r.id })
                          }}
                          className="gap-2"
                        >
                          <span className="min-w-0 flex-1 truncate">#{r.id} {r.title}</span>
                          <span className="shrink-0 font-mono text-badge text-subtle-foreground tabular-nums">
                            {r.standing.complete ? r.standing.score : `${r.standing.signed}/${r.standing.of}`}
                          </span>
                        </DropdownMenuItem>
                      ))}
                      {offered.has("open_review") && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onSelect={() => setCreatingReview(true)} className="gap-2">
                            <PlusIcon className="size-3.5" aria-hidden />
                            New review…
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {gitHead && (
                  <span className="inline-flex items-center gap-1 font-mono text-badge text-subtle-foreground tabular-nums">
                    <GitBranchIcon className="size-3" aria-hidden />
                    <span>{gitBranch ?? "HEAD"} · {gitHead}</span>
                  </span>
                )}
                {offered.has("open_review") && reviews.length <= 1 && (
                  <Button size="icon-xs" variant="ghost" tip="New review" onClick={() => setCreatingReview(true)}>
                    <PlusIcon className="size-3.5" aria-hidden />
                  </Button>
                )}
                <Button size="icon-xs" variant="ghost" tip="Sync git" onClick={() => void act("sync_git")}>
                  <RefreshCwIcon className="size-3.5" aria-hidden />
                </Button>
                {role === "follower" && (
                  <Button size="xs" variant="outline" onClick={stealLease}>
                    Take control
                  </Button>
                )}
              </div>
            </header>

            {/* Verdict & perspective filter strip */}
            <section aria-label="Standing" className="flex flex-col gap-3 border-b border-border-subtle pb-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2.5">
                  <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                    {active.standing.complete ? active.standing.score : "—"}
                    <span className="ml-0.5 text-body font-normal text-subtle-foreground">/100</span>
                  </span>
                  <span className="text-meta text-muted-foreground">{active.standing.said}</span>
                </div>
                <span className="font-mono text-badge text-subtle-foreground tabular-nums">
                  {active.base} → {active.head}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setFilterPerspective("all")
                    setSigningPerspective(null)
                  }}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-badge transition-colors",
                    filterPerspective === "all"
                      ? "bg-foreground/[0.09] font-medium text-foreground"
                      : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                  )}
                >
                  <span>All</span>
                  <span className="font-mono text-subtle-foreground tabular-nums">{active.findings.length}</span>
                </button>
                {active.perspectives.map((p) => {
                  const selected = filterPerspective === p.name

                  return (
                    <button
                      key={p.name}
                      type="button"
                      onClick={() => {
                        setFilterPerspective(selected ? "all" : p.name)
                        setSigningPerspective(null)
                      }}
                      className={cn(
                        "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full px-2.5 text-badge transition-colors",
                        selected
                          ? "bg-foreground/[0.09] font-medium text-foreground"
                          : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
                      )}
                    >
                      <span>{p.name}</span>
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          p.stale
                            ? "text-destructive"
                            : p.signed
                              ? "text-foreground/80"
                              : "text-subtle-foreground",
                        )}
                      >
                        {p.stale ? "stale" : p.score === null ? "unsigned" : p.score}
                      </span>
                    </button>
                  )
                })}
              </div>

              {selectedPerspective && (
                <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-body font-medium text-foreground">{selectedPerspective.name}</span>
                        <span className="font-mono text-badge text-subtle-foreground tabular-nums">
                          {selectedPerspective.sum}
                        </span>
                      </div>
                      <p className="text-meta text-muted-foreground">{selectedPerspective.framing}</p>
                    </div>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setSigningPerspective(
                          signingPerspective === selectedPerspective.name ? null : selectedPerspective.name,
                        )
                        setSignNote("")
                      }}
                    >
                      <CheckCircle2Icon className="size-3" aria-hidden />
                      {selectedPerspective.signed ? "Re-sign" : "Sign"}
                    </Button>
                  </div>

                  {selectedPerspective.signature && (
                    <div className="border-l-2 border-border pl-3 text-meta text-foreground/90">
                      <span className="font-medium">{selectedPerspective.signature.by}</span>{" "}
                      <span className="font-mono text-badge text-subtle-foreground">
                        {selectedPerspective.signature.head}
                      </span>{" "}
                      — {selectedPerspective.signature.note}
                    </div>
                  )}

                  {signingPerspective === selectedPerspective.name && (
                    <form
                      className="flex items-center gap-1.5"
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setSigningPerspective(null)
                        }
                      }}
                      onSubmit={(e) => {
                        e.preventDefault()
                        const note = signNote.trim()
                        if (!note) {
                          return
                        }
                        void act("sign", {
                          id: active.id,
                          perspective: selectedPerspective.name,
                          note,
                        }).then((res) => {
                          if (res.result.ok) {
                            setSignNote("")
                            setSigningPerspective(null)
                          }
                        })
                      }}
                    >
                      <Input
                        autoFocus
                        value={signNote}
                        onChange={(e) => setSignNote(e.target.value)}
                        placeholder={`Sign ${selectedPerspective.name} — what you verified…`}
                        className="h-7 flex-1 text-meta"
                      />
                      <Button size="xs" type="submit">
                        Save
                      </Button>
                      <Button size="xs" variant="ghost" type="button" onClick={() => setSigningPerspective(null)}>
                        Cancel
                      </Button>
                    </form>
                  )}
                </div>
              )}
            </section>

            {/* Builder Account */}
            <section aria-label="Builder account" className="flex flex-col gap-2 border-b border-border-subtle pb-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-meta font-semibold text-muted-foreground">Account</span>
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
                    void act("account", { id: active.id, text: accountDraft }).then((res) => {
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
                    placeholder="Explain what changed, why, and what was verified…"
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
                <p className="text-meta text-subtle-foreground">No builder account recorded yet.</p>
              )}
            </section>

            {/* Findings */}
            <section aria-label="Findings" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-meta font-semibold text-muted-foreground">Findings</span>
                  <span className="font-mono text-meta text-subtle-foreground tabular-nums">
                    {visibleFindings.length}
                  </span>
                </div>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setAddingFinding((v) => !v)
                    if (filterPerspective !== "all") {
                      setFindingPerspective(filterPerspective)
                    }
                  }}
                >
                  {addingFinding ? (
                    <>
                      <XIcon className="size-3" aria-hidden />
                      <span>Cancel</span>
                    </>
                  ) : (
                    <>
                      <PlusIcon className="size-3" aria-hidden />
                      <span>Finding</span>
                    </>
                  )}
                </Button>
              </div>

              {addingFinding && (
                <form
                  className="mb-2 flex flex-col gap-2 border-b border-border-subtle pb-4"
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
                        setAddingFinding(false)
                      }
                    })
                  }}
                >
                  <div className="flex flex-wrap gap-1.5">
                    <Select value={findingPerspective} onValueChange={setFindingPerspective}>
                      <SelectTrigger className="h-7 w-36 text-meta">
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
                      <SelectTrigger className="h-7 w-32 text-meta">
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
                      className="h-7 min-w-40 flex-1 font-mono text-meta"
                    />
                  </div>
                  <div className="flex gap-1.5">
                    <Input
                      autoFocus
                      value={findingSummary}
                      onChange={(e) => setFindingSummary(e.target.value)}
                      placeholder="Concrete evidence-backed finding…"
                      className="h-7 flex-1 text-meta"
                    />
                    <Button size="xs" type="submit">
                      Add
                    </Button>
                  </div>
                </form>
              )}

              {visibleFindings.length === 0 ? (
                <p className="py-4 text-meta text-subtle-foreground">No findings recorded yet.</p>
              ) : (
                <div className="flex flex-col">
                  {visibleFindings.map((f) => {
                    const isAnswering = answeringFindingId === f.id

                    return (
                      <div
                        key={f.id}
                        className="relative flex flex-col gap-1.5 border-b border-border-subtle py-3 pl-3.5"
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "absolute top-3 bottom-3 left-0 w-0.5 rounded-full",
                            severityGutter(f.severity),
                          )}
                        />
                        <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2 font-mono text-badge text-subtle-foreground">
                            <span className="tabular-nums">#{f.id}</span>
                            <span className="text-muted-foreground">{f.perspective}</span>
                            <span className="truncate">{f.where}</span>
                            {f.state !== "open" && (
                              <span
                                className={cn(
                                  "font-sans",
                                  f.state === "closed" ? "text-subtle-foreground" : "text-primary",
                                )}
                              >
                                {f.state}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {f.state !== "closed" && (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() => {
                                  setAnsweringFindingId(isAnswering ? null : f.id)
                                  setAnswerDraft("")
                                }}
                              >
                                {isAnswering ? "Cancel" : "Answer"}
                              </Button>
                            )}
                            {f.state !== "closed" ? (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  void act("resolve", { id: active.id, finding: f.id, state: "closed" })
                                }
                              >
                                Close
                              </Button>
                            ) : (
                              <Button
                                size="xs"
                                variant="ghost"
                                onClick={() =>
                                  void act("resolve", { id: active.id, finding: f.id, state: "open" })
                                }
                              >
                                Reopen
                              </Button>
                            )}
                          </div>
                        </div>

                        <p
                          className={cn(
                            "text-body leading-snug",
                            f.state === "closed" ? "text-muted-foreground" : "text-foreground",
                          )}
                        >
                          {f.summary}
                        </p>

                        {f.answer && (
                          <p className="border-l-2 border-border-subtle pl-2.5 text-meta text-muted-foreground">
                            <span className="font-medium text-foreground/85">{f.answer.by}:</span>{" "}
                            {f.answer.text}
                          </p>
                        )}

                        {isAnswering && (
                          <form
                            className="flex flex-wrap items-center gap-1.5 pt-1"
                            onKeyDown={(e) => {
                              if (e.key === "Escape") {
                                setAnsweringFindingId(null)
                              }
                            }}
                            onSubmit={(e) => {
                              e.preventDefault()
                              const text = answerDraft.trim()
                              if (!text) {
                                return
                              }
                              void act("answer", {
                                id: active.id,
                                finding: f.id,
                                state: "fixed",
                                text,
                              }).then((r) => {
                                if (r.result.ok) {
                                  setAnswerDraft("")
                                  setAnsweringFindingId(null)
                                }
                              })
                            }}
                          >
                            <Input
                              autoFocus
                              value={answerDraft}
                              onChange={(e) => setAnswerDraft(e.target.value)}
                              placeholder="Builder answer…"
                              className="h-7 min-w-44 flex-1 text-meta"
                            />
                            <Button size="xs" type="submit">
                              Mark fixed
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              type="button"
                              onClick={() => {
                                const text = answerDraft.trim()
                                if (!text) {
                                  return
                                }
                                void act("answer", {
                                  id: active.id,
                                  finding: f.id,
                                  state: "disputed",
                                  text,
                                }).then((r) => {
                                  if (r.result.ok) {
                                    setAnswerDraft("")
                                    setAnsweringFindingId(null)
                                  }
                                })
                              }}
                            >
                              Dispute
                            </Button>
                          </form>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      <Dialog open={creatingReview} onOpenChange={setCreatingReview}>
        <DialogContent className="max-w-sm p-4">
          <DialogHeader>
            <DialogTitle className="text-body font-semibold">New review</DialogTitle>
          </DialogHeader>
          <form
            className="flex flex-col gap-2.5"
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = newTitle.trim()
              if (!trimmed) {
                return
              }
              void act("open_review", { title: trimmed, perspectives: newPerspectives }).then((res) => {
                if (res.result.ok) {
                  setNewTitle("")
                  setCreatingReview(false)
                }
              })
            }}
          >
            <Input
              autoFocus
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Review title…"
              className="h-7 text-meta"
            />
            <Input
              value={newPerspectives}
              onChange={(e) => setNewPerspectives(e.target.value)}
              placeholder="security,cleanliness,testing,lean"
              className="h-7 font-mono text-badge"
            />
            <DialogFooter>
              <Button type="button" size="xs" variant="ghost" onClick={() => setCreatingReview(false)}>
                Cancel
              </Button>
              <Button size="xs" type="submit" disabled={!offered.has("open_review")}>
                Open review
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function mountReviewUi(): void {
  mountBabaUi(ReviewApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountReviewUi()
}
