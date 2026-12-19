// Phase 2 Explorer UI — minimal Instrument aesthetic: segmented sidebar, hairline excerpts with 2px status gutters, collapsed trace, clickable reader lines

import "./styles.css"
import { useState } from "react"
import {
  BookmarkPlusIcon,
  CheckIcon,
  ChevronRightIcon,
  FileTextIcon,
  FolderIcon,
  FolderTreeIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshCwIcon,
  XIcon,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Frame,
  Input,
  mountBabaUi,
  Segmented,
  Sidebar,
  Textarea,
  useSurface,
} from "babavoss/ui"
import type { PieceStatus } from "../pieces.ts"
import type { Exploration, OpenFileState, Stroke } from "../surface.ts"

interface ExplorationSummary {
  readonly id: number
  readonly question: string
  readonly answered: boolean
  readonly pieces: number
  readonly stalePieces: number
}

function pieceGutter(status: PieceStatus): string {
  if (status === "hold") {
    return "bg-success"
  }
  if (status === "moved") {
    return "bg-warning"
  }

  return "bg-destructive"
}

function pieceTextTone(status: PieceStatus): string {
  if (status === "hold") {
    return "text-success"
  }
  if (status === "moved") {
    return "text-warning"
  }

  return "text-destructive"
}

function ExplorerApp() {
  const { view, role, offered, error, act, stealLease } = useSurface("/")
  const [sidebarPane, setSidebarPane] = useState<"journal" | "files">("journal")
  const [creatingExploration, setCreatingExploration] = useState(false)
  const [question, setQuestion] = useState("")
  const [editingAnswer, setEditingAnswer] = useState(false)
  const [answerDraft, setAnswerDraft] = useState("")
  const [showTrace, setShowTrace] = useState(false)
  const [keepingRange, setKeepingRange] = useState(false)
  const [keepStart, setKeepStart] = useState("1")
  const [keepEnd, setKeepEnd] = useState("20")
  const [keepWhy, setKeepWhy] = useState("")
  const [addingStroke, setAddingStroke] = useState(false)
  const [strokeArea, setStrokeArea] = useState("")
  const [strokeIntent, setStrokeIntent] = useState("")

  const facts = view?.facts ?? {}
  const activeTab = (typeof facts.activeTab === "string" ? facts.activeTab : "journal") as "journal" | "reader" | "change"
  const currentDir = typeof facts.currentDir === "string" ? facts.currentDir : "."
  const dirEntries = (Array.isArray(facts.dirEntries) ? facts.dirEntries : []) as string[]
  const openFile = (facts.openFile ?? null) as OpenFileState | null
  const active = (facts.active ?? null) as Exploration | null
  const explorations = (Array.isArray(facts.explorations) ? facts.explorations : []) as ExplorationSummary[]
  const strokes = (Array.isArray(facts.strokes) ? facts.strokes : []) as Stroke[]
  const change = (facts.change ?? { base: "main", files: [], commits: [] }) as {
    readonly base: string
    readonly files: readonly string[]
    readonly commits: readonly string[]
  }

  const parentDir = currentDir === "." ? null : currentDir.includes("/") ? currentDir.slice(0, currentDir.lastIndexOf("/")) : "."

  const handleLineClick = (lineNum: number) => {
    if (!active) {
      return
    }
    if (!keepingRange) {
      setKeepStart(String(lineNum))
      setKeepEnd(String(lineNum))
      setKeepingRange(true)
      return
    }
    const start = Number(keepStart) || lineNum
    if (lineNum >= start) {
      setKeepEnd(String(lineNum))
    } else {
      setKeepStart(String(lineNum))
      setKeepEnd(String(start))
    }
  }

  const sidebar = (
    <div className="flex flex-col gap-2.5 p-2">
      <Segmented
        label="Sidebar view"
        size="xs"
        value={sidebarPane}
        options={[
          { value: "journal", label: "Journal" },
          { value: "files", label: "Files" },
        ]}
        onChange={setSidebarPane}
      />

      {sidebarPane === "journal" ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-1.5">
            <span className="text-badge font-medium text-subtle-foreground tabular-nums">
              Explorations · {explorations.length}
            </span>
            {offered.has("explore") && (
              <Button
                size="icon-xs"
                variant="ghost"
                tip={creatingExploration ? "Cancel" : "New exploration"}
                onClick={() => setCreatingExploration((v) => !v)}
              >
                {creatingExploration ? <XIcon className="size-3" /> : <PlusIcon className="size-3" />}
              </Button>
            )}
          </div>

          {creatingExploration && (
            <form
              className="flex flex-col gap-1.5 border-b border-border-subtle px-1 pb-2.5"
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setCreatingExploration(false)
                }
              }}
              onSubmit={(e) => {
                e.preventDefault()
                if (!question.trim()) {
                  return
                }
                void act("explore", { question }).then((res) => {
                  if (res.result.ok) {
                    setQuestion("")
                    setCreatingExploration(false)
                  }
                })
              }}
            >
              <Input
                autoFocus
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask one question to keep…"
                className="h-7 text-meta"
              />
              <Button size="xs" type="submit" disabled={!offered.has("explore")}>
                Create
              </Button>
            </form>
          )}

          {explorations.length === 0 ? (
            <p className="px-2 py-2 text-meta text-subtle-foreground">No explorations yet.</p>
          ) : (
            <Sidebar.List>
              {explorations.map((e) => (
                <Sidebar.Item
                  key={e.id}
                  label={e.question}
                  active={active?.id === e.id && activeTab === "journal"}
                  meta={e.stalePieces > 0 ? `${e.stalePieces}!` : `${e.pieces}p`}
                  onClick={() => {
                    setEditingAnswer(false)
                    setShowTrace(false)
                    void act("select_exploration", { id: e.id })
                    void act("focus_tab", { tab: "journal" })
                  }}
                />
              ))}
            </Sidebar.List>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-1 border-b border-border-subtle px-1 pb-1.5">
            <span className="min-w-0 truncate font-mono text-badge text-muted-foreground">{currentDir}</span>
            <div className="flex shrink-0 items-center gap-0.5">
              {parentDir && (
                <Button size="xs" variant="ghost" onClick={() => void act("list_dir", { path: parentDir })}>
                  ..
                </Button>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                tip="Load directory"
                onClick={() => void act("list_dir", { path: currentDir })}
              >
                <RefreshCwIcon className="size-3" aria-hidden />
              </Button>
            </div>
          </div>

          {dirEntries.length === 0 ? (
            <p className="px-2 py-2 text-meta text-subtle-foreground">Click refresh to load directory.</p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {dirEntries.map((entry) => {
                const fullPath = currentDir === "." ? entry : `${currentDir}/${entry}`
                const looksLikeFile = entry.includes(".")

                return (
                  <button
                    key={entry}
                    type="button"
                    className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-meta text-foreground/90 transition-colors hover:bg-accent"
                    onClick={() => void act(looksLikeFile ? "read_file" : "list_dir", { path: fullPath })}
                  >
                    {looksLikeFile ? (
                      <FileTextIcon className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                    ) : (
                      <FolderIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                    )}
                    <span className="truncate font-mono text-badge">{entry}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <Frame.Split
      id="explorer"
      sidebarTitle="Explorer"
      sidebar={sidebar}
      headerNav={
        <div className="flex items-center gap-2">
          <FolderTreeIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <Segmented
            label="Explorer view"
            size="xs"
            value={activeTab}
            options={[
              { value: "journal", label: "Journal" },
              { value: "reader", label: "Reader" },
              { value: "change", label: "Change" },
            ]}
            onChange={(tab) => void act("focus_tab", { tab })}
          />
        </div>
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {offered.has("verify_pieces") && (
            <Button size="xs" variant="ghost" onClick={() => void act("verify_pieces")}>
              Verify
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void act("read_change", { base: change.base })}>
            <GitBranchIcon className="size-3" aria-hidden />
            Read change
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

        {activeTab === "journal" && (
          !active ? (
            <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-3 text-center">
              <FolderTreeIcon className="size-6 text-subtle-foreground" aria-hidden />
              <p className="text-body font-medium text-foreground">No exploration selected</p>
              <p className="text-meta text-muted-foreground">
                Keep decisive line ranges against a question so Explorer verifies whether they still hold.
              </p>
              {offered.has("explore") && (
                <Button size="xs" variant="outline" onClick={() => setCreatingExploration(true)}>
                  <PlusIcon className="size-3" aria-hidden />
                  New exploration
                </Button>
              )}
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-2xl flex-col gap-7">
              {/* Question & settled answer */}
              <section className="flex flex-col gap-2 border-b border-border-subtle pb-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <h1 className="text-title font-semibold text-foreground">{active.question}</h1>
                    <span className={cn("font-mono text-badge", active.answer ? "text-success" : "text-subtle-foreground")}>
                      {active.answer ? "answered" : "open"}
                    </span>
                  </div>
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setEditingAnswer((v) => !v)
                      setAnswerDraft(active.answer)
                    }}
                  >
                    {editingAnswer ? "Cancel" : active.answer ? "Edit" : "Answer"}
                  </Button>
                </div>

                {editingAnswer ? (
                  <form
                    className="flex flex-col gap-2 pt-1"
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (!answerDraft.trim()) {
                        return
                      }
                      void act("answer", { text: answerDraft }).then((res) => {
                        if (res.result.ok) {
                          setEditingAnswer(false)
                        }
                      })
                    }}
                  >
                    <Textarea
                      autoFocus
                      rows={3}
                      value={answerDraft}
                      onChange={(e) => setAnswerDraft(e.target.value)}
                      placeholder="Record the settled answer once the pieces decide it…"
                      className="text-meta"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button size="xs" variant="ghost" type="button" onClick={() => setEditingAnswer(false)}>
                        Cancel
                      </Button>
                      <Button size="xs" type="submit">
                        Save
                      </Button>
                    </div>
                  </form>
                ) : active.answer ? (
                  <p className="text-body leading-relaxed whitespace-pre-wrap text-foreground/95">{active.answer}</p>
                ) : (
                  <p className="text-meta text-subtle-foreground">No answer settled yet.</p>
                )}
              </section>

              {/* Kept pieces */}
              <section className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2 pb-1">
                  <span className="text-meta font-semibold text-muted-foreground">Kept pieces</span>
                  <span className="font-mono text-meta text-subtle-foreground tabular-nums">
                    {active.pieces.length}
                  </span>
                </div>
                {active.pieces.length === 0 ? (
                  <p className="py-3 text-meta text-subtle-foreground">
                    No kept pieces yet. Open a file in Reader to stamp a decisive range.
                  </p>
                ) : (
                  <div className="flex flex-col">
                    {active.pieces.map((p) => (
                      <div key={p.id} className="relative flex flex-col gap-1.5 border-b border-border-subtle py-3 pl-3.5">
                        <span
                          aria-hidden
                          className={cn("absolute top-3 bottom-3 left-0 w-0.5 rounded-full", pieceGutter(p.status))}
                        />
                        <div className="flex items-center justify-between gap-2 font-mono text-badge">
                          <code className="truncate text-foreground/90 tabular-nums">
                            {p.path}:{p.start}-{p.end}
                          </code>
                          <span className={cn("shrink-0 tabular-nums", pieceTextTone(p.status))}>
                            {p.status}
                            {p.movedTo ? ` → L${p.movedTo.start}-${p.movedTo.end}` : ""}
                          </span>
                        </div>
                        <p className="text-body leading-snug text-foreground">{p.why}</p>
                        {p.excerpt && (
                          <pre className="overflow-x-auto rounded-md bg-well p-2.5 font-mono text-badge text-foreground/90">
                            {p.excerpt}
                          </pre>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Trace (collapsed by default) */}
              <section className="flex flex-col gap-1.5">
                <button
                  type="button"
                  aria-expanded={showTrace}
                  onClick={() => setShowTrace((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 self-start text-meta text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronRightIcon
                    className={cn("size-3.5 transition-transform motion-reduce:transition-none", showTrace && "rotate-90")}
                    aria-hidden
                  />
                  <span>Trace</span>
                  <span className="font-mono text-badge text-subtle-foreground tabular-nums">{active.trace.length}</span>
                </button>
                {showTrace && (
                  <div className="flex flex-col gap-0.5 border-l border-border-subtle pl-3">
                    {active.trace.length === 0 ? (
                      <p className="py-1 text-badge text-subtle-foreground">No trace entries.</p>
                    ) : (
                      active.trace.map((t, i) => (
                        <div key={`${t.at}-${i}`} className="flex items-center gap-2 font-mono text-badge text-muted-foreground">
                          <span className="text-foreground/80">{t.action}</span>
                          <span className="truncate">{t.target}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </section>
            </div>
          )
        )}

        {activeTab === "reader" && (
          !openFile ? (
            <div className="mx-auto my-auto flex max-w-sm flex-col items-center gap-3 text-center">
              <FileTextIcon className="size-6 text-subtle-foreground" aria-hidden />
              <p className="text-meta text-muted-foreground">Pick a file from the Files tab to inspect it here.</p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  setSidebarPane("files")
                  void act("list_dir", { path: currentDir })
                }}
              >
                <RefreshCwIcon className="size-3" aria-hidden />
                Load files
              </Button>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-2.5">
                <div className="flex min-w-0 items-baseline gap-2 font-mono text-meta">
                  <span className="truncate font-medium text-foreground">{openFile.path}</span>
                  <span className="shrink-0 text-badge text-subtle-foreground tabular-nums">
                    {openFile.totalLines} lines
                  </span>
                </div>
                {active && (
                  <Button size="xs" variant="ghost" onClick={() => setKeepingRange((v) => !v)}>
                    {keepingRange ? (
                      <>
                        <XIcon className="size-3" aria-hidden />
                        <span>Cancel</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlusIcon className="size-3" aria-hidden />
                        <span>Keep range</span>
                      </>
                    )}
                  </Button>
                )}
              </div>

              {active && keepingRange && (
                <form
                  className="flex flex-wrap items-center gap-1.5 border-b border-border-subtle pb-2.5"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!keepWhy.trim()) {
                      return
                    }
                    void act("keep", {
                      path: openFile.path,
                      start: Number(keepStart),
                      end: Number(keepEnd),
                      why: keepWhy,
                    }).then((res) => {
                      if (res.result.ok) {
                        setKeepWhy("")
                        setKeepingRange(false)
                      }
                    })
                  }}
                >
                  <Input
                    value={keepStart}
                    onChange={(e) => setKeepStart(e.target.value)}
                    className="h-7 w-14 font-mono text-badge tabular-nums"
                    aria-label="Start line"
                  />
                  <span className="text-meta text-subtle-foreground">–</span>
                  <Input
                    value={keepEnd}
                    onChange={(e) => setKeepEnd(e.target.value)}
                    className="h-7 w-14 font-mono text-badge tabular-nums"
                    aria-label="End line"
                  />
                  <Input
                    autoFocus
                    value={keepWhy}
                    onChange={(e) => setKeepWhy(e.target.value)}
                    placeholder="Why this range decides it…"
                    className="h-7 min-w-52 flex-1 text-meta"
                  />
                  <Button size="xs" type="submit">
                    Keep
                  </Button>
                </form>
              )}

              <div className="overflow-x-auto rounded-md bg-well/40 font-mono text-badge">
                {openFile.lines.slice(0, 400).map((line, idx) => {
                  const lineNum = idx + 1
                  const inSelection =
                    keepingRange && lineNum >= Number(keepStart) && lineNum <= Number(keepEnd)

                  return (
                    <div
                      key={idx}
                      className={cn(
                        "flex px-3 py-0.5 hover:bg-foreground/[0.04]",
                        inSelection && "bg-selection/18",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => handleLineClick(lineNum)}
                        className="w-10 shrink-0 cursor-pointer pr-3 text-right text-subtle-foreground select-none tabular-nums hover:text-foreground"
                      >
                        {lineNum}
                      </button>
                      <span className="whitespace-pre text-foreground/95">{line}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        )}

        {activeTab === "change" && (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-7">
            {/* Strokes */}
            <section className="flex flex-col gap-1.5 border-b border-border-subtle pb-5">
              <div className="flex items-center justify-between gap-2 pb-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-meta font-semibold text-muted-foreground">Strokes</span>
                  <span className="font-mono text-meta text-subtle-foreground tabular-nums">{strokes.length}</span>
                </div>
                <Button size="xs" variant="ghost" onClick={() => setAddingStroke((v) => !v)}>
                  {addingStroke ? (
                    <>
                      <XIcon className="size-3" aria-hidden />
                      <span>Cancel</span>
                    </>
                  ) : (
                    <>
                      <PlusIcon className="size-3" aria-hidden />
                      <span>Stroke</span>
                    </>
                  )}
                </Button>
              </div>

              {addingStroke && (
                <form
                  className="mb-2 flex flex-wrap gap-1.5 border-b border-border-subtle pb-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!strokeArea.trim() || !strokeIntent.trim()) {
                      return
                    }
                    void act("add_stroke", { area: strokeArea, intent: strokeIntent }).then((res) => {
                      if (res.result.ok) {
                        setStrokeArea("")
                        setStrokeIntent("")
                        setAddingStroke(false)
                      }
                    })
                  }}
                >
                  <Input
                    value={strokeArea}
                    onChange={(e) => setStrokeArea(e.target.value)}
                    placeholder="backend/internal/"
                    className="h-7 w-40 font-mono text-badge"
                  />
                  <Input
                    autoFocus
                    value={strokeIntent}
                    onChange={(e) => setStrokeIntent(e.target.value)}
                    placeholder="Directory-altitude intent…"
                    className="h-7 min-w-44 flex-1 text-meta"
                  />
                  <Button size="xs" type="submit">
                    Add
                  </Button>
                </form>
              )}

              {strokes.length === 0 ? (
                <p className="py-2 text-meta text-subtle-foreground">No strokes planned yet.</p>
              ) : (
                <div className="flex flex-col">
                  {strokes.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-start justify-between gap-3 border-b border-border-subtle/70 py-2.5"
                    >
                      <div className="min-w-0">
                        <code className="font-mono text-badge text-primary">{st.area}</code>
                        <p className={cn("text-body", st.done && "text-muted-foreground line-through")}>
                          {st.intent}
                        </p>
                      </div>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => void act("toggle_stroke", { id: st.id, done: !st.done })}
                      >
                        <CheckIcon className="size-3" aria-hidden />
                        {st.done ? "Done" : "Mark done"}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Changed files */}
            <section className="flex flex-col gap-1 border-b border-border-subtle pb-5">
              <div className="flex items-baseline gap-2 pb-1">
                <span className="text-meta font-semibold text-muted-foreground">Changed files vs {change.base}</span>
                <span className="font-mono text-meta text-subtle-foreground tabular-nums">{change.files.length}</span>
              </div>
              {change.files.length === 0 ? (
                <p className="py-1 text-meta text-subtle-foreground">Use Read change to inspect git diff.</p>
              ) : (
                change.files.map((f) => (
                  <div key={f} className="truncate py-0.5 font-mono text-badge text-foreground/90">
                    {f}
                  </div>
                ))
              )}
            </section>

            {/* Commits */}
            <section className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2 pb-1">
                <span className="text-meta font-semibold text-muted-foreground">Commits</span>
                <span className="font-mono text-meta text-subtle-foreground tabular-nums">{change.commits.length}</span>
              </div>
              {change.commits.length === 0 ? (
                <p className="py-1 text-meta text-subtle-foreground">No commits ahead of {change.base}.</p>
              ) : (
                change.commits.map((c) => (
                  <div key={c} className="truncate py-0.5 font-mono text-badge text-foreground/90">
                    {c}
                  </div>
                ))
              )}
            </section>
          </div>
        )}
      </div>
    </Frame.Split>
  )
}

export function mountExplorerUi(): void {
  mountBabaUi(ExplorerApp)
}

if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountExplorerUi()
}
