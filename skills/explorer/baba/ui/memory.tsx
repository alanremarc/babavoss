// The memory's pages, each one magnification. The overview: the question being asked, the strokes in play, the change
// in one line. The journal reads as questions; a question opens to its answer and its pieces, one row each (`path:lines`
// — why — how it stands), the trace folded beneath. The strokes read by state; a stroke opens to its paths, each told
// whether the change touches it yet.
import { useState, type ReactNode } from "react"
import { ChevronRight, CircleIcon, TelescopeIcon } from "lucide-react"
import { Content, cn } from "babavoss/ui"
import { useLive, useTab } from "babavoss/ui"
import { StateGlyph, Stands } from "./marks.tsx"
import { escaped } from "./rows.ts"
import type { ExplorationView, JournalView, Overview, PieceRow, StrokesView, StrokeState, StrokeView } from "./types.ts"

/** A group's name: small and quiet, never a banner; what it counts beside it, fainter. */
const Head = ({ count, children }: { count?: ReactNode; children: ReactNode }) => (
  <h2 className="flex items-center gap-2 px-2 pt-4 pb-1 text-meta font-medium text-muted-foreground">
    {children}
    {count !== undefined && <span className="font-normal text-muted-foreground/60 tabular-nums">{count}</span>}
  </h2>
)

const Faint = ({ children }: { children: ReactNode }) => <p className="px-2 py-1 text-meta text-muted-foreground/70">{children}</p>

/** Whether a question is still open: a ring while asked, a filled dot once answered. */
const Asked = ({ open }: { open: boolean }) => (
  <CircleIcon aria-label={open ? "open" : "answered"} className={cn("size-2.5 shrink-0", open ? "text-primary" : "fill-muted-foreground/50 text-muted-foreground/50")} />
)

export function OverviewPage({ view }: { view: Overview }) {
  const { navigate } = useTab()
  const now = typeof view.now === "string" ? undefined : view.now

  return (
    <Content.Prose title="Explorer" meta={<span>{view.project}</span>}>
      <section>
        <Head>{now && !now.open ? "Last asked" : "Asking"}</Head>
        {now ? (
          <Content.Row
            quiet
            leading={<Asked open={now.open} />}
            title={now.question}
            subtitle={`${now.pieces} kept · ${now.traced} traced${now.open ? "" : " · answered"}`}
            meta={`#${now.n}`}
            drill
            onClick={() => navigate(now.at)}
          />
        ) : (
          <Faint>Nothing is being explored now.</Faint>
        )}

        {view.strokes.length > 0 && (
          <>
            <Head count={view.strokes.length}>Planned</Head>
            {view.strokes.map((stroke) => (
              <Content.Row key={stroke.n} quiet leading={<StateGlyph state={stroke.state} />} title={stroke.title} meta={stroke.touched.replace(" paths touched", " touched")} onClick={() => navigate(stroke.at)} />
            ))}
          </>
        )}

        <Head>Change</Head>
        {typeof view.change === "string" ? (
          <Faint>{view.change}</Faint>
        ) : (
          <Content.Row quiet title={view.change.said} drill onClick={() => navigate((view.change as { at: string }).at)} />
        )}

        {view.reached && (
          <>
            <Head>Reach</Head>
            <Content.Row
              quiet
              title={<span className="font-mono">{view.reached.path || "."}</span>}
              subtitle={view.reached.files ? `${view.reached.files} files reach it · ${view.reached.rings}` : "nothing reaches it"}
              meta={view.reached.entries[0]}
            />
          </>
        )}
      </section>

      <nav className="flex gap-4 border-t border-border/60 px-2 pt-3 text-meta text-muted-foreground">
        <button type="button" className="hover:text-foreground" onClick={() => navigate("/journal")}>
          Journal <span className="tabular-nums text-muted-foreground/60">{view.journal.explorations}</span>
        </button>
        <button type="button" className="hover:text-foreground" onClick={() => navigate("/strokes")}>
          Strokes {view.settled && <span className="text-muted-foreground/60">· {view.settled.split(",")[0]}</span>}
        </button>
      </nav>
    </Content.Prose>
  )
}

export function JournalPage() {
  const { navigate } = useTab()
  const { view } = useLive<JournalView>("/journal")

  if (!view) return null
  if (!view.explorations.length) return <Content.Empty icon={<TelescopeIcon />} title="No questions asked yet">An exploration starts when an agent asks the tree a question.</Content.Empty>

  return (
    <Content.Prose title="Journal" meta={`${view.explorations.length}`}>
      <div>
        {view.explorations.map((e) => (
          <Content.Row key={e.n} quiet leading={<Asked open={e.open} />} title={e.question} subtitle={e.stands ?? "nothing kept"} meta={`#${e.n}`} onClick={() => navigate(e.at)} />
        ))}
      </div>
    </Content.Prose>
  )
}

/** One kept piece as a row: where, why, and how it stands now. */
function Piece({ piece }: { piece: PieceRow }) {
  const { navigate } = useTab()
  const [path = "", lines] = piece.piece.split(/:(?=[\d-]+$)/)
  const line = (piece.now ?? lines ?? "").split("-")[0]
  // The place by its last two names, which tell it apart from a sibling; the whole path on hover.
  const near = path.split("/").slice(-2).join("/")

  return (
    <button type="button" title={piece.piece} onClick={() => navigate(escaped(`${piece.at}${line ? `:${line}` : ""}`))} className="group flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left hover:bg-foreground/[0.04]">
      <span className="shrink-0 font-mono text-meta text-foreground">
        {near}
        {lines && <span className="text-muted-foreground">:{lines}</span>}
      </span>
      <span className="min-w-0 flex-1 truncate text-body text-muted-foreground group-hover:text-foreground">{piece.why}</span>
      <Stands status={piece.status} now={piece.now} />
    </button>
  )
}

export function ExplorationPage({ n }: { n: string }) {
  const { view } = useLive<ExplorationView>(`/journal/${n}`)
  const [traced, setTraced] = useState(false)

  if (!view) return <Content.Empty title="No such exploration">It may have been asked in another worktree and not yet heard.</Content.Empty>

  return (
    <Content.Prose title={view.title} meta={<span>{`#${view.n} · ${view.open ? "open" : "answered"}${view.current ? " · current" : ""}`}</span>}>
      {view.answered !== "not yet" ? <Content.Markdown density="note" text={view.answered} /> : <Faint>Not answered yet.</Faint>}

      <section>
        <Head count={view.pieces.length}>Kept</Head>
        {view.pieces.length ? view.pieces.map((piece) => <Piece key={piece.k} piece={piece} />) : <Faint>Nothing kept yet.</Faint>}
      </section>

      {view.trace.length > 0 && (
        <section>
          <button type="button" onClick={() => setTraced((was) => !was)} className="flex items-center gap-1 px-2 text-meta font-medium text-muted-foreground hover:text-foreground">
            <ChevronRight aria-hidden className={cn("size-3.5 transition-transform motion-reduce:transition-none", traced && "rotate-90")} />
            Trace <span className="font-normal text-muted-foreground/60 tabular-nums">{view.trace.length}</span>
          </button>
          {traced && (
            <ol className="mt-1 flex flex-col gap-0.5 px-2 font-mono text-meta text-muted-foreground">
              {view.dropped && <li className="text-muted-foreground/60">{view.dropped}</li>}
              {view.trace.map((line, i) => (
                <li key={i} className="truncate" title={line}>
                  {line}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
    </Content.Prose>
  )
}

/** Where each state stands on the page, work under way first: a state the baba adds fails the types until it is placed here. */
const SHOWN: Record<StrokeState, number> = { doing: 0, planned: 1, done: 2, dropped: 3 }

export function StrokesPage() {
  const { navigate } = useTab()
  const { view } = useLive<StrokesView>("/strokes")

  if (!view) return null

  const all = (Object.keys(SHOWN) as StrokeState[]).sort((a, b) => SHOWN[a] - SHOWN[b]).filter((state) => view[state]?.length)

  if (!all.length) return <Content.Empty icon={<TelescopeIcon />} title="No strokes laid">A stroke is a change planned over a few directories.</Content.Empty>

  return (
    <Content.Prose title="Strokes">
      <div>
        {all.map((state) => (
          <section key={state}>
            <Head count={view[state].length}>{state[0]!.toUpperCase() + state.slice(1)}</Head>
            {view[state].map((stroke) => (
              <Content.Row key={stroke.n} quiet leading={<StateGlyph state={stroke.state} />} title={stroke.title} meta={stroke.touched.replace(" paths touched", " touched")} onClick={() => navigate(stroke.at)} />
            ))}
          </section>
        ))}
      </div>
    </Content.Prose>
  )
}

export function StrokePage({ n }: { n: string }) {
  const { navigate } = useTab()
  const { view } = useLive<StrokeView>(`/strokes/${n}`)

  if (!view) return <Content.Empty title="No such stroke" />

  return (
    <Content.Prose title={view.title} meta={<span className="inline-flex items-center gap-1.5"><StateGlyph state={view.state} />{`#${view.n} · ${view.state} · ${view.touched}`}</span>}>
      {view.why && <Content.Markdown density="note" text={view.why} />}
      <section>
        <Head count={view.paths.length}>Paths</Head>
        {view.paths.map((one) => (
          <Content.Row
            key={one.path}
            quiet
            title={<span className="font-mono">{one.path}</span>}
            meta={<span className={one.touched === "not yet" ? "text-muted-foreground/60" : "text-warning"}>{one.touched}</span>}
            onClick={one.touched === "not yet" ? undefined : () => navigate(one.at)}
          />
        ))}
      </section>
    </Content.Prose>
  )
}
