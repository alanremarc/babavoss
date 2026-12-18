// Phase 2 Explorer UI built with Baba Voss UI kit (Frame.Split, shadcn, Tailwind v4 tokens)

import "./styles.css"
import { useState } from "react"
import {
  BookmarkPlusIcon,
  CheckIcon,
  FileTextIcon,
  FolderIcon,
  FolderTreeIcon,
  GitBranchIcon,
  PlusIcon,
  RefreshCwIcon,
} from "lucide-react"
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
import type { PieceStatus } from "../pieces.ts"
import type { Exploration, OpenFileState, Stroke } from "../surface.ts"

interface ExplorationSummary {
  readonly id: number
  readonly question: string
  readonly answered: boolean
  readonly pieces: number
  readonly stalePieces: number
}

function statusBadge(status: PieceStatus): string {
  if (status === "hold") {
    return "border-success/40 bg-success/10 text-success"
  }
  if (status === "moved") {
    return "border-warning/40 bg-warning/10 text-warning"
  }

  return "border-destructive/40 bg-destructive/10 text-destructive"
}

function ExplorerApp() {
  const { view, gen, role, offered, error, act, stealLease } = useSurface("/")
  const [question, setQuestion] = useState("")
  const [answerDraft, setAnswerDraft] = useState("")
  const [keepStart, setKeepStart] = useState("1")
  const [keepEnd, setKeepEnd] = useState("20")
  const [keepWhy, setKeepWhy] = useState("")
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

  const sidebar = (
    <div className="flex flex-col gap-3 p-2">
      <form
        className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/70 p-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (!question.trim()) {
            return
          }
          void act("explore", { question }).then((res) => {
            if (res.result.ok) {
              setQuestion("")
            }
          })
        }}
      >
        <Input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask one question to keep…"
          className="h-7 text-meta"
        />
        <Button size="xs" type="submit" disabled={!offered.has("explore")}>
          <PlusIcon className="size-3" aria-hidden />
          New exploration
        </Button>
      </form>

      <Sidebar.Section title={`Journal (${explorations.length})`}>
        {explorations.length === 0 ? (
          <p className="px-2 py-1 text-meta text-muted-foreground">No explorations recorded yet.</p>
        ) : (
          <Sidebar.List>
            {explorations.map((e) => (
              <Sidebar.Item
                key={e.id}
                label={e.question}
                active={active?.id === e.id && activeTab === "journal"}
                meta={`${e.pieces}p`}
                onClick={() => {
                  void act("select_exploration", { id: e.id })
                  void act("focus_tab", { tab: "journal" })
                }}
              />
            ))}
          </Sidebar.List>
        )}
      </Sidebar.Section>

      <Sidebar.Section title={`Tree (${currentDir})`}>
        <div className="flex items-center gap-1 px-1 pb-1">
          <Button size="xs" variant="outline" className="flex-1" onClick={() => void act("list_dir", { path: currentDir })}>
            <RefreshCwIcon className="size-3" aria-hidden />
            Load tree
          </Button>
          {parentDir && (
            <Button size="xs" variant="ghost" onClick={() => void act("list_dir", { path: parentDir })}>
              ..
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-0.5">
          {dirEntries.map((entry) => {
            const fullPath = currentDir === "." ? entry : `${currentDir}/${entry}`
            const looksLikeFile = entry.includes(".")

            return (
              <button
                key={entry}
                type="button"
                className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-left text-meta text-foreground/90 hover:bg-accent"
                onClick={() => void act(looksLikeFile ? "read_file" : "list_dir", { path: fullPath })}
              >
                {looksLikeFile ? (
                  <FileTextIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <FolderIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="truncate font-mono text-badge">{entry}</span>
              </button>
            )
          })}
        </div>
      </Sidebar.Section>
    </div>
  )

  return (
    <Frame.Split
      id="explorer"
      sidebarTitle="Explorer"
      sidebar={sidebar}
      headerNav={
        <div className="flex items-center gap-2">
          <FolderTreeIcon className="size-3.5 text-muted-foreground" aria-hidden />
          <Header.Segments
            label="Explorer view"
            value={activeTab}
            options={[
              { id: "journal", label: "Journal" },
              { id: "reader", label: "Reader" },
              { id: "change", label: "Change & Strokes" },
            ]}
            set={(tab) => void act("focus_tab", { tab })}
          />
        </div>
      }
      headerTools={
        <div className="flex items-center gap-1.5">
          {offered.has("verify_pieces") && (
            <Button size="xs" variant="outline" onClick={() => void act("verify_pieces")}>
              Verify pieces
            </Button>
          )}
          <Button size="xs" variant="outline" onClick={() => void act("read_change", { base: change.base })}>
            <GitBranchIcon className="size-3" aria-hidden />
            Read change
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

        {activeTab === "journal" && (
          !active ? (
            <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-2 text-center">
              <FolderTreeIcon className="size-6 text-muted-foreground/70" aria-hidden />
              <p className="text-body font-medium text-foreground">Filesystem Memory Keeper</p>
              <p className="text-meta text-muted-foreground">
                Start an exploration for a question worth keeping, read files from the tree, and stamp the decisive line ranges so Explorer verifies whether they still hold.
              </p>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
              <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <h1 className="text-title font-semibold text-foreground">{active.question}</h1>
                  <Badge variant={active.answer ? "default" : "outline"} className="text-badge">
                    {active.answer ? "Answered" : "Open"}
                  </Badge>
                </div>
                {active.answer && <p className="text-body whitespace-pre-wrap text-foreground/95">{active.answer}</p>}
                <form
                  className="flex flex-col gap-2 pt-1"
                  onSubmit={(e) => {
                    e.preventDefault()
                    if (!answerDraft.trim()) {
                      return
                    }
                    void act("answer", { text: answerDraft }).then((res) => {
                      if (res.result.ok) {
                        setAnswerDraft("")
                      }
                    })
                  }}
                >
                  <Textarea
                    rows={2}
                    value={answerDraft}
                    onChange={(e) => setAnswerDraft(e.target.value)}
                    placeholder="Record the settled answer once the pieces decide it…"
                    className="text-meta"
                  />
                  <div className="flex justify-end">
                    <Button size="xs" type="submit" variant="outline">
                      Save answer
                    </Button>
                  </div>
                </form>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Kept pieces ({active.pieces.length})
                </span>
                {active.pieces.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border p-4 text-center text-meta text-muted-foreground">
                    No kept pieces yet. Open a file in Reader to stamp a decisive range.
                  </p>
                ) : (
                  active.pieces.map((p) => (
                    <div key={p.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <code className="font-mono text-meta text-foreground">
                          {p.path}:{p.start}-{p.end}
                        </code>
                        <Badge variant="outline" className={cn("text-badge", statusBadge(p.status))}>
                          {p.status}
                          {p.movedTo ? ` → L${p.movedTo.start}-${p.movedTo.end}` : ""}
                        </Badge>
                      </div>
                      <p className="text-body text-foreground">{p.why}</p>
                      {p.excerpt && (
                        <pre className="overflow-x-auto rounded-md bg-muted/60 p-2.5 font-mono text-badge text-foreground/90">
                          {p.excerpt}
                        </pre>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3.5">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Trace ({active.trace.length})
                </span>
                {active.trace.map((t, i) => (
                  <div key={`${t.at}-${i}`} className="flex items-center gap-2 font-mono text-badge text-muted-foreground">
                    <span className="text-foreground/80">{t.action}</span>
                    <span className="truncate">{t.target}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        )}

        {activeTab === "reader" && (
          !openFile ? (
            <div className="mx-auto my-auto text-center text-meta text-muted-foreground">
              Click Load tree in the sidebar and pick a file to read it here.
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-4xl flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
                <span className="font-mono text-meta font-medium text-foreground">
                  {openFile.path} ({openFile.totalLines} lines)
                </span>
                {active && (
                  <form
                    className="flex flex-wrap items-center gap-1.5"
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
                        }
                      })
                    }}
                  >
                    <Input value={keepStart} onChange={(e) => setKeepStart(e.target.value)} className="h-7 w-14 font-mono text-badge" aria-label="Start line" />
                    <span className="text-meta text-muted-foreground">–</span>
                    <Input value={keepEnd} onChange={(e) => setKeepEnd(e.target.value)} className="h-7 w-14 font-mono text-badge" aria-label="End line" />
                    <Input value={keepWhy} onChange={(e) => setKeepWhy(e.target.value)} placeholder="Why this range decides it…" className="h-7 w-52 text-meta" />
                    <Button size="xs" type="submit">
                      <BookmarkPlusIcon className="size-3" aria-hidden />
                      Keep piece
                    </Button>
                  </form>
                )}
              </div>
              <div className="overflow-x-auto rounded-xl border border-border bg-card font-mono text-badge">
                {openFile.lines.slice(0, 400).map((line, idx) => (
                  <div key={idx} className="flex border-b border-border/30 px-3 py-0.5 hover:bg-muted/40">
                    <span className="w-10 shrink-0 pr-3 text-right text-muted-foreground select-none tabular-nums">
                      {idx + 1}
                    </span>
                    <span className="whitespace-pre text-foreground/95">{line}</span>
                  </div>
                ))}
              </div>
            </div>
          )
        )}

        {activeTab === "change" && (
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
            <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
              <div className="flex items-center justify-between">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Strokes ({strokes.length})
                </span>
              </div>
              <form
                className="flex flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!strokeArea.trim() || !strokeIntent.trim()) {
                    return
                  }
                  void act("add_stroke", { area: strokeArea, intent: strokeIntent }).then((res) => {
                    if (res.result.ok) {
                      setStrokeArea("")
                      setStrokeIntent("")
                    }
                  })
                }}
              >
                <Input value={strokeArea} onChange={(e) => setStrokeArea(e.target.value)} placeholder="src/daemon/" className="h-7 w-40 font-mono text-badge" />
                <Input value={strokeIntent} onChange={(e) => setStrokeIntent(e.target.value)} placeholder="Directory-altitude intent…" className="h-7 flex-1 text-meta" />
                <Button size="xs" type="submit">Add stroke</Button>
              </form>
              {strokes.map((st) => (
                <div key={st.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-3 py-2">
                  <div className="min-w-0">
                    <code className="font-mono text-badge text-primary">{st.area}</code>
                    <p className={cn("text-body", st.done && "line-through text-muted-foreground")}>{st.intent}</p>
                  </div>
                  <Button
                    size="xs"
                    variant={st.done ? "secondary" : "outline"}
                    onClick={() => void act("toggle_stroke", { id: st.id, done: !st.done })}
                  >
                    <CheckIcon className="size-3" aria-hidden />
                    {st.done ? "Done" : "Mark done"}
                  </Button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Changed files vs {change.base} ({change.files.length})
                </span>
                {change.files.length === 0 ? (
                  <p className="text-meta text-muted-foreground">Click Read change to inspect git diff.</p>
                ) : (
                  change.files.map((f) => (
                    <div key={f} className="font-mono text-badge text-foreground/90">{f}</div>
                  ))
                )}
              </div>
              <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
                <span className="text-badge font-medium tracking-wide text-muted-foreground uppercase">
                  Commits ({change.commits.length})
                </span>
                {change.commits.length === 0 ? (
                  <p className="text-meta text-muted-foreground">No commits ahead of {change.base}.</p>
                ) : (
                  change.commits.map((c) => (
                    <div key={c} className="font-mono text-badge text-foreground/90">{c}</div>
                  ))
                )}
              </div>
            </div>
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
