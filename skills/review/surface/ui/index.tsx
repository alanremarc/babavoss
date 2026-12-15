// Review page: one Frame.Sheet whose route is the depth. At rest a review is one number, or "2 of 4 signed" where a
// number would mislead, over its perspectives' cells; one step in, its findings as one-line rows, by perspective or by
// file; one more, a finding with what it breaks and the code around it. How the score is computed is one click from the
// number, as arithmetic the person can check by hand. Reviewers act through `baba`; the page draws, and the person reads.
import { useDeferredValue, useState, type ReactNode } from "react"
import { CalculatorIcon, ScaleIcon } from "lucide-react"
import { Button, Content, Frame, Header, Popover, PopoverContent, PopoverTrigger, cn, useInspector, usePref } from "babavoss/kit"
import { matchRoute, useLive, useTab } from "babavoss/ui"
import { highlightLines, languageOf } from "./highlight.ts"
import {
  ago,
  Head,
  Pin,
  Score,
  SEVERITIES,
  useNow,
  type FindingRow,
  type FindingView,
  type PerspectiveCell,
  type PerspectiveView,
  type ReviewRow,
  type ReviewView,
} from "./parts.tsx"

type Where = { n?: string; name?: string; k?: string }

const whereOf = (route: string): Where =>
  matchRoute(route, "/:n/perspectives/:name") ?? matchRoute(route, "/:n/findings/:k") ?? matchRoute(route, "/:n") ?? {}

/** How often a seat was freed for a new reviewer, said wherever a score it touches shows; nothing where never. */
const reseatedSaid = (times = 0) => (times ? `reseated ${times === 1 ? "once" : `${times}×`}` : "")

/** A review in a few words: from its base to the tree it last read. */
const span = (r: Pick<ReviewRow, "base" | "head">) => `${r.base} → ${r.head || "…"}`

function Reviews() {
  const { navigate } = useTab()
  const now = useNow(30_000)
  const { view } = useLive<{ reviews: ReviewRow[]; repository: string }>("/")
  const reviews = view?.reviews ?? []

  if (!reviews.length)
    return (
      <Content.Empty icon={<ScaleIcon />} title="No change under review">
        An agent starts one from a base, such as <code className="font-mono">review base=main</code>.
      </Content.Empty>
    )

  return (
    <Content.Prose>
      <div className="-mx-2 flex flex-col">
        {reviews.map((r) => (
          <Content.Row
            key={r.n}
            quiet
            onClick={() => navigate(r.at)}
            leading={<span className="w-10 text-right font-mono text-large font-semibold tabular-nums">{r.score ?? <span className="text-meta font-normal text-muted-foreground">{r.standing === "reading" ? "reading" : "—"}</span>}</span>}
            title={
              <span>
                <span className="font-mono text-muted-foreground">R{r.n}</span> <span className="font-mono">{span(r)}</span>
              </span>
            }
            subtitle={[r.standing === "complete" ? "complete" : r.signed, r.open ? `${r.open} open` : "", reseatedSaid(r.reseated), r.worktree ? `in ${r.worktree}` : ""].filter(Boolean).join(" · ")}
            meta={ago(r.t, now)}
          />
        ))}
      </div>
    </Content.Prose>
  )
}

/** How the score is computed, as arithmetic: the weights, each perspective's own sum, and the rule that makes them one number or none. */
function Arithmetic({ it }: { it: ReviewView }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" tip="How the score is computed">
          <CalculatorIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,90vw)] p-3 text-meta">
        <div className="flex gap-3 font-mono tabular-nums">
          {SEVERITIES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5">
              <Pin severity={s} state="open" size={7} /> {s} {it.arithmetic.weights[s]}
            </span>
          ))}
        </div>
        <table className="mt-3 w-full font-mono tabular-nums">
          <tbody>
            {it.perspectives.map((p) => (
              <tr key={p.name} className={cn(!p.signed && "text-muted-foreground/60")}>
                <td className="py-0.5 pr-3 font-sans text-muted-foreground">{p.name}</td>
                <td className="py-0.5">{p.signed ? p.sum : "unsigned: no score"}</td>
                <td className="py-0.5 text-right text-warning">{[p.stale ? "stale" : "", reseatedSaid(p.reseated)].filter(Boolean).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 border-t border-border/60 pt-2 font-mono tabular-nums">
          {it.complete ? `lowest of ${it.perspectives.length} = ${it.score}` : `incomplete: ${[it.unsigned?.length && `${it.unsigned.join(", ")} unsigned`, it.stale?.length && `${it.stale.join(", ")} stale`].filter(Boolean).join("; ") || "no perspectives"}`}
        </p>
        <p className="mt-2 leading-relaxed text-muted-foreground">{it.arithmetic.rule}</p>
      </PopoverContent>
    </Popover>
  )
}

/** One perspective at rest: its name, its score as it stands, and a dot for each finding that counts against it. */
function Cell({ cell, findings }: { cell: PerspectiveCell; findings: FindingRow[] }) {
  const { navigate } = useTab()
  const mine = findings.filter((f) => f.perspective === cell.name && f.state !== "closed")

  return (
    <button type="button" onClick={() => navigate(cell.at)} className="flex min-w-0 flex-col gap-1.5 bg-background px-3 py-2.5 text-left transition-colors hover:bg-foreground/[0.03]">
      <span className="flex items-baseline justify-between gap-2">
        <span className="truncate text-meta text-muted-foreground">{cell.name}</span>
        <span className={cn("text-badge uppercase tracking-wider", cell.stale || cell.reseated ? "text-warning" : "text-muted-foreground/60")}>
          {[cell.stale ? "stale" : cell.signed ? "" : "unsigned", reseatedSaid(cell.reseated)].filter(Boolean).join(" · ")}
        </span>
      </span>
      <Score cell={cell} className="text-title font-semibold leading-none" />
      <span className="flex min-h-2 flex-wrap gap-1">
        {mine.map((f) => (
          <Pin key={f.k} severity={f.severity} state={f.state} size={6} />
        ))}
      </span>
    </button>
  )
}

/** A finding as one line: its dot, where, what, and its state where it is not open. */
function Line({ f, file = true }: { f: FindingRow; file?: boolean }) {
  const { navigate } = useTab()

  return (
    <button type="button" onClick={() => navigate(f.at)} className={cn("flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1 text-left hover:bg-foreground/[0.04]", f.state === "closed" && "opacity-55")}>
      <Pin severity={f.severity} state={f.state} />
      <span className="max-w-[40%] shrink-0 truncate font-mono text-meta text-muted-foreground" title={f.where}>
        {file ? f.where.split("/").at(-1) : f.where.match(/:\d+$/)?.[0]}
      </span>
      <span className="min-w-0 flex-1 truncate text-body text-foreground/90">
        <Content.Markdown inline text={f.text.split("\n")[0] ?? ""} />
      </span>
      {f.state !== "open" && <span className="shrink-0 text-meta text-muted-foreground">{f.state}</span>}
    </button>
  )
}

type Pivot = "perspective" | "file"

function Findings({ findings, order }: { findings: FindingRow[]; order: string[] }) {
  const [pivot, setPivot] = usePref<Pivot>("review.groupBy", "perspective")
  const keyOf = (f: FindingRow) => (pivot === "perspective" ? f.perspective : f.where.replace(/:\d+$/, "") || "(the change)")
  const keys = pivot === "perspective" ? order.filter((p) => findings.some((f) => f.perspective === p)) : [...new Set(findings.map(keyOf))].sort()
  const rank = (f: FindingRow) => Number(f.state === "closed") * 10 + SEVERITIES.indexOf(f.severity)

  return (
    <section className="flex flex-col">
      <Head title="Findings" count={findings.length}>
        {findings.length > 0 && (
          <Header.Segments
            label="Group findings"
            value={pivot}
            set={setPivot}
            options={[
              { id: "perspective", label: "Perspective" },
              { id: "file", label: "File" },
            ]}
          />
        )}
      </Head>
      {findings.length === 0 && <p className="px-2 text-meta text-muted-foreground">None recorded yet.</p>}
      {keys.map((key) => (
        <div key={key} className="mt-2">
          <div className={cn("px-2 pb-0.5 text-meta text-muted-foreground/80", pivot === "file" && "truncate font-mono")}>{key}</div>
          {findings
            .filter((f) => keyOf(f) === key)
            .sort((a, b) => rank(a) - rank(b) || a.k - b.k)
            .map((f) => (
              <Line key={f.k} f={f} file={pivot === "perspective"} />
            ))}
        </div>
      ))}
    </section>
  )
}

/** Text that folds to one line until it is opened. */
function Folded({ text }: { text: string }) {
  const [open, setOpen] = useState(false)

  return open ? (
    <div className="px-2">
      <Content.Markdown text={text} density="note" />
      <button type="button" onClick={() => setOpen(false)} className="mt-1 text-meta text-muted-foreground hover:text-foreground">
        Fold
      </button>
    </div>
  ) : (
    <button type="button" onClick={() => setOpen(true)} className="w-full truncate rounded-md px-2 py-1 text-left text-body text-foreground/80 hover:bg-foreground/[0.04]">
      <Content.Markdown inline text={text.split("\n").find((l) => l.trim()) ?? ""} />
    </button>
  )
}

function Review({ n }: { n: string }) {
  const { view: it } = useLive<ReviewView>(`/${n}`)
  const [figure, setFigure] = useState<HTMLDivElement | null>(null)

  useInspector({
    id: "review-score",
    name: "Review Score",
    slot: "content/prose",
    ...(it && !it.complete && { status: "warn" as const }),
    summary: it ? (it.complete ? `score ${it.score}` : it.signed) : "missing",
    facts: it ? { perspectives: it.perspectives.length, findings: it.findings.length, open: it.open, moved: it.moved } : {},
    element: figure,
  })

  if (!it || String(it.n) !== n) return <Content.Empty title={`No review ${n}`} />

  const reading = it.standing === "reading"

  return (
    <Content.Prose>
      <div ref={setFigure} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          {reading ? (
            <span className="text-title text-muted-foreground">Reading the change</span>
          ) : it.complete ? (
            <span className="text-figure leading-none font-semibold tabular-nums">{it.score}</span>
          ) : (
            <span className="text-title leading-none font-semibold text-foreground">{it.signed}</span>
          )}
          {!reading && <Arithmetic it={it} />}
        </div>
        <div className="flex flex-wrap items-center gap-x-2 text-meta text-muted-foreground">
          {!reading && !it.complete && <span className="text-warning">incomplete</span>}
          <span className="font-mono">{span(it)}</span>
          <span>{it.files.length} files</span>
          {it.moved && <span className="text-warning">tree moved since read</span>}
        </div>
      </div>

      {!reading && (
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border/60 @xl:grid-cols-4">
          {it.perspectives.map((p) => (
            <Cell key={p.name} cell={p} findings={it.findings} />
          ))}
        </div>
      )}

      {!reading && <Findings findings={it.findings} order={it.perspectives.map((p) => p.name)} />}

      {it.account_text && (
        <section>
          <Head title="Account" />
          <Folded text={it.account_text} />
        </section>
      )}
    </Content.Prose>
  )
}

function Perspective({ n, name }: { n: string; name: string }) {
  const now = useNow(30_000)
  const { view: it } = useLive<PerspectiveView>(`/${n}/perspectives/${name}`)

  if (!it) return <Content.Empty title={`Review ${n} has no perspective ${name}`} />

  const cell = { score: it.score, signed: !!it.signed, stale: !!it.signed?.stale }

  return (
    <Content.Prose>
      <div className="flex flex-col gap-1">
        <div className="flex items-baseline gap-3">
          <Score cell={cell} className="text-figure leading-none font-semibold" />
          <span className={cn("text-meta", cell.stale ? "text-warning" : "text-muted-foreground")}>
            {!it.signed ? "unsigned: no score" : cell.stale ? `stale: signed on ${it.signed.head}` : `signed on ${it.signed.head}`}
          </span>
        </div>
        {it.signed && <span className="font-mono text-meta text-muted-foreground tabular-nums">{it.sum}</span>}
        {it.reseated ? <span className="text-meta text-warning">{reseatedSaid(it.reseated)}</span> : null}
      </div>
      <Content.Markdown text={it.framing} density="note" className="text-foreground/85" />
      {it.signed?.note && (
        <section>
          <Head title="Signature" />
          <Folded text={it.signed.note} />
        </section>
      )}
      <section>
        <Head title="Findings" count={it.findings.length} />
        {it.findings.length === 0 && <p className="px-2 text-meta text-muted-foreground">None recorded yet.</p>}
        {it.findings.map((f) => (
          <Line key={f.k} f={f} />
        ))}
      </section>
      {it.seats && (
        <section>
          <Head title="Seat" count={it.seats.length} />
          {it.seats.map((s, i) => (
            <div key={i} className="flex gap-2 px-2 py-1 text-meta">
              <span className={cn("w-16 shrink-0", s.act === "reseated" ? "text-warning" : "text-foreground")}>{s.act}</span>
              <span className="min-w-0 flex-1 text-muted-foreground">
                {s.why ? <Content.Markdown inline text={s.why} /> : null}
                {s.voided ? <span className="font-mono"> · voided the signature on {s.voided.slice(0, 7)}</span> : null}
              </span>
              <span className="shrink-0 text-muted-foreground/70">
                {s.by} {ago(s.t, now)}
              </span>
            </div>
          ))}
        </section>
      )}
    </Content.Prose>
  )
}

/** The lines of the file around a finding, from the tree it was pinned on, its own line marked. */
function Quote({ file, line, quote }: { file: string; line: number; quote: { from: number; lines: string[] } }) {
  const lit = highlightLines(quote.lines.join("\n"), languageOf(file))

  return (
    <div className="review-quote overflow-x-auto rounded-md bg-foreground/[0.03] py-1.5 font-mono text-meta leading-relaxed">
      {lit.map((html, i) => (
        <div key={i} className={cn("flex whitespace-pre", quote.from + i === line && "review-at")}>
          <span className="w-10 shrink-0 pr-3 text-right text-muted-foreground/50 tabular-nums select-none">{quote.from + i}</span>
          <span dangerouslySetInnerHTML={{ __html: html || " " }} />
        </div>
      ))}
    </div>
  )
}

function Finding({ n, k }: { n: string; k: string }) {
  const { navigate } = useTab()
  const now = useNow(30_000)
  const { view: f } = useLive<FindingView>(`/${n}/findings/${k}`)

  if (!f) return <Content.Empty title={`Review ${n} has no finding ${k}`} />

  return (
    <Content.Prose>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-muted-foreground">
        <Pin severity={f.severity} state={f.state} />
        <span className="text-foreground">{f.severity}</span>
        <span>{f.state}</span>
        <span>·</span>
        <button type="button" onClick={() => navigate(f.perspective_page.at)} className="underline decoration-border underline-offset-2 hover:decoration-foreground">
          {f.perspective}
        </button>
        <span>·</span>
        <span className="font-mono">{f.where}</span>
        {f.weight > 0 && (
          <span className="ml-auto font-mono tabular-nums" title="What it takes from its perspective's score">
            −{f.weight}
          </span>
        )}
      </div>
      <Content.Markdown text={f.text} />
      {f.breaks && (
        <section>
          <Head title="Breaks" />
          <div className="px-2">
            <Content.Markdown text={f.breaks} density="note" />
          </div>
        </section>
      )}
      {f.quote && (
        <section>
          <Head title={f.current ? "At the head" : `At ${f.tree}, an older tree`} />
          <Quote file={f.file} line={f.line} quote={f.quote} />
        </section>
      )}
      {f.trail.length > 0 && (
        <section>
          <Head title="Answers" count={f.trail.length} />
          {f.trail.map((s, i) => (
            <div key={i} className="flex gap-2 px-2 py-1 text-meta">
              <span className="w-16 shrink-0 text-foreground">{s.state}</span>
              <span className="min-w-0 flex-1 text-muted-foreground">
                <Content.Markdown inline text={s.note} />
              </span>
              <span className="shrink-0 text-muted-foreground/70">
                {s.by} {ago(s.t, now)}
              </span>
            </div>
          ))}
        </section>
      )}
    </Content.Prose>
  )
}

export default function ReviewSurface() {
  const { address, route, navigate } = useTab()
  // The page drawn follows the route once its first read lands: until then the page before stays, never a blank frame.
  const shown = useDeferredValue(route)
  const { n, name, k } = whereOf(shown)
  const crumbs: ReactNode[] = []

  if (n) crumbs.push(<Header.Crumb key="all" label="Reviews" onClick={() => navigate("/")} />)
  if (n && (name || k)) crumbs.push(<Header.Crumb key="r" label={`R${n}`} onClick={() => navigate(`/${n}`)} />)

  const title = name ?? (k ? `Finding ${k}` : n ? `R${n}` : "Reviews")
  const page = name && n ? <Perspective n={n} name={name} /> : k && n ? <Finding n={n} k={k} /> : n ? <Review n={n} /> : <Reviews />

  return (
    <Frame.Sheet
      headerLabel="Review"
      headerNav={
        <>
          {crumbs}
          <Header.Title>{title}</Header.Title>
        </>
      }
      headerTools={<Header.Copy uri={`${address}${shown === "/" ? "" : shown}`} />}
    >
      {page}
    </Frame.Sheet>
  )
}
