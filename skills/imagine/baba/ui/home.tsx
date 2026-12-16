// Imagine's home: the session's direction, laid out in the order a returning person asks of it, with the boards beneath.
// First whether anything waits on them; then where they started and where it heads, side by side; then what root
// understands they want, with a mark for a line that is wrong; the rail down the side with every step named whole and a
// small board mark on a step a board pictures; what is not settled; and, folded, how it turned. Finalize is the person's
// alone. Under it all, quiet, the project's boards as one-line rows: each opens its stage.
import { useState, type ReactNode } from "react"
import { Check, Compass, Flag, LayoutTemplate, RotateCcw, X } from "lucide-react"
import { Button, Content, Frame, Header, Input, Popover, PopoverContent, PopoverTrigger, Tooltip, TooltipContent, TooltipTrigger, cn } from "babavoss/ui"
import { useHandle, useLive, useTab } from "babavoss/ui"
import { Chevron, Head } from "./parts.tsx"

type Turn = { said: string; so: string; t: number }
type Picture = { at: string; title?: string; missing?: true }
type Step = { state: "done" | "now" | "next" | "skipped"; step: string; note: string; board?: Picture }
type BoardRow = { at: string; source: "tracked" | "local"; name: string; title: string; widgets: number; overlaps: number }
type Home = {
  name: string
  line: string
  standing: string
  started: Turn | null
  turns: Turn[]
  understood: { k: number; text: string; off: boolean }[]
  rail: Step[]
  next: { text: string; who: "root" | "person" }
  open: string[]
  final: { t: number; note: string } | null
  boards: BoardRow[]
  broken?: string
}

/** How many turns show, newest first, before the rest fold away. */
const RECENT = 3
const when = (t: number) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "")

function Section({ title, count, children }: { title: ReactNode; count?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <Head count={count}>{title}</Head>
      {children}
    </section>
  )
}

/** The first answer: does anything wait on the person. Amber and named when it does; quiet when root moves. */
function Move({ next }: { next: Home["next"] }) {
  const yours = next.who === "person"

  return (
    <div
      className={cn(
        "flex items-baseline gap-3 rounded-lg border px-3 py-2",
        yours ? "border-warning/50 bg-warning/10" : "border-border/60 bg-foreground/3",
      )}
    >
      <span className={cn("shrink-0 text-body font-medium", yours ? "text-warning" : "text-muted-foreground")}>{yours ? "Your move" : "Root is on it"}</span>
      <span className="min-w-0 text-body text-foreground/90">{next.text}</span>
    </div>
  )
}

/** Where the session started and where it heads, as a pair: the person's first words, then the change in one line. */
function FromTo({ started, line }: { started: Turn | null; line: string }) {
  return (
    <div className="grid grid-cols-[3rem_1fr] items-baseline gap-x-3 gap-y-1">
      {started && (
        <>
          <Head>From</Head>
          <Said text={started.said} lines={1} />
        </>
      )}
      {line && (
        <>
          <Head>To</Head>
          <p className="text-title font-medium text-foreground">{line}</p>
        </>
      )}
    </div>
  )
}

/** A step's picture: a small board mark that opens it, or, for a board deleted since, the same mark struck and still. */
function PictureMark({ board }: { board: Picture }) {
  const { navigate } = useTab()
  const tip = board.missing ? `Board missing: ${board.at.replace("/boards/", "")}` : `Open board: ${board.title ?? board.at}`

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={tip}
          disabled={board.missing}
          className={cn(
            "ml-1.5 inline-flex translate-y-[2px] rounded-sm p-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring",
            board.missing ? "text-destructive/70" : "text-muted-foreground/70 hover:bg-foreground/8 hover:text-foreground",
          )}
          onClick={() => navigate(board.at)}
        >
          <LayoutTemplate className={cn("size-3", board.missing && "opacity-60")} />
          {board.missing && <span className="sr-only">missing</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  )
}

/** The rail down the side: every step named whole, done ticked, the present one ringed with its note under it. */
function Rail({ rail }: { rail: Step[] }) {
  return (
    <Section title="Steps">
      <ol className="flex flex-col">
        {rail.map((step) => (
          <li key={step.step} className="relative border-l-2 border-border py-1 pl-4" title={step.note || undefined}>
            <span
              className={cn(
                "absolute top-2 -left-[7px] grid size-3 place-items-center rounded-full bg-background",
                step.state === "done" && "bg-muted-foreground/50 text-background",
                step.state === "now" && "bg-warning ring-2 ring-warning/30",
                step.state === "next" && "border border-muted-foreground/60",
                step.state === "skipped" && "border border-dashed border-muted-foreground/40",
              )}
            >
              {step.state === "done" && <Check className="size-2" strokeWidth={3} />}
            </span>
            <span
              className={cn(
                "block text-body",
                step.state === "now" ? "font-medium text-foreground" : "text-muted-foreground",
                step.state === "skipped" && "line-through opacity-60",
              )}
            >
              {step.step}
              {step.board && <PictureMark board={step.board} />}
            </span>
            {step.state === "now" && step.note && <span className="block text-meta text-muted-foreground">{step.note}</span>}
          </li>
        ))}
      </ol>
    </Section>
  )
}

/** What root understands, a line each; the mark for a line that is wrong is always faintly there, so it is found at a glance. */
function Understood({ lines }: { lines: Home["understood"] }) {
  const off = useHandle("off")

  return (
    <Section title={off ? "What root understands you want · ✕ a line that is wrong" : "What root understood you want"}>
      <ol className="flex flex-col">
        {lines.map((line) => (
          <li key={line.k} className="group -mx-2 flex items-start gap-2 rounded-md px-2 py-1 hover:bg-foreground/3">
            <span className="w-4 shrink-0 text-end font-mono text-meta leading-5 text-muted-foreground tabular-nums">{line.k}</span>
            <span className={cn("min-w-0 flex-1 text-body", line.off ? "text-muted-foreground line-through decoration-destructive/60" : "text-foreground/90")}>
              {line.text}
            </span>
            {off && (
              <button
                type="button"
                aria-label={line.off ? `Line ${line.k} is off: undo` : `Mark line ${line.k} off: not what I want`}
                title={line.off ? "Undo: this is what I want" : "Not what I want"}
                className={cn(
                  "shrink-0 rounded-sm p-0.5 hover:bg-foreground/8 hover:text-foreground",
                  line.off ? "text-destructive" : "text-muted-foreground/40 group-hover:text-muted-foreground",
                )}
                onClick={() => off.call({ k: line.k })}
              >
                {line.off ? <RotateCcw className="size-3.5" /> : <X className="size-3.5" />}
              </button>
            )}
          </li>
        ))}
      </ol>
    </Section>
  )
}

/** How it turned, newest first: each turn as what followed from it, the person's own words a click away; the newest shows them. */
function Turns({ turns }: { turns: Turn[] }) {
  const [all, setAll] = useState(false)
  const items = turns.map((turn, i) => ({ ...turn, n: i + 1 })).reverse()
  const shown = all ? items : items.slice(0, RECENT)
  const hidden = items.length - shown.length

  return (
    <Section title={`How it turned · ${turns.length} turn${turns.length === 1 ? "" : "s"}`}>
      <ol className="flex flex-col gap-1">
        {shown.map((turn, i) => (
          <TurnRow key={turn.n} turn={turn} open={i === 0} />
        ))}
      </ol>
      {hidden > 0 && (
        <button type="button" className="self-start text-meta text-muted-foreground hover:text-foreground hover:underline" onClick={() => setAll(true)}>
          {hidden} earlier
        </button>
      )}
    </Section>
  )
}

function TurnRow({ turn, open }: { turn: Turn & { n: number }; open: boolean }) {
  const [shown, setShown] = useState(open)

  return (
    <li className="-mx-2 flex items-start gap-2 rounded-md px-2 py-0.5">
      <span className="w-4 shrink-0 text-end font-mono text-meta leading-5 text-muted-foreground tabular-nums" title={when(turn.t)}>
        {turn.n}
      </span>
      <div className="min-w-0 flex-1">
        <button type="button" className="flex w-full items-start gap-1 text-start text-body text-foreground/90" onClick={() => setShown(!shown)}>
          <span className="min-w-0 flex-1">{turn.so}</span>
          <Chevron open={shown} className="mt-1" />
        </button>
        {shown && <Said text={turn.said} />}
      </div>
    </li>
  )
}

/** The person's words, quoted, cut until clicked. */
function Said({ text, lines = 3 }: { text: string; lines?: 1 | 3 }) {
  const [whole, setWhole] = useState(false)

  return (
    <button
      type="button"
      className={cn("block w-full text-start text-meta text-muted-foreground italic", !whole && (lines === 1 ? "line-clamp-1" : "line-clamp-3"))}
      onClick={() => setWhole(!whole)}
    >
      “{text}”
    </button>
  )
}

/** Finalize, the person's alone: a short note if they want one, then one click. */
function Finalize() {
  const finalize = useHandle("finalize")
  const [note, setNote] = useState("")
  const [open, setOpen] = useState(false)

  if (!finalize) return null

  return (
    <div className="border-t border-border/50 pt-4">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm">
            <Flag className="size-3.5" /> Finalize
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-80 flex-col gap-2">
          <p className="text-meta text-muted-foreground">Ends this direction. Root writes nothing more to it until you reopen it.</p>
          <Input value={note} maxLength={280} placeholder="A note, if you want one" onChange={(event) => setNote(event.target.value)} />
          <Button
            size="sm"
            disabled={finalize.pending}
            onClick={async () => {
              if ((await finalize.call({ note })).outcome === "written") setOpen(false)
            }}
          >
            Finalize
          </Button>
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** The project's boards, quiet and secondary: a row each, its title and how many widgets; a draft board says so. */
function Boards({ boards, broken }: { boards: BoardRow[]; broken?: string }) {
  const { navigate } = useTab()

  return (
    <Section title="Boards" count={boards.length || undefined}>
      {broken ? (
        <p className="text-meta text-destructive">{broken}</p>
      ) : boards.length === 0 ? (
        <p className="text-meta text-muted-foreground">
          None yet. A board is a <code className="font-mono">*.canvas.json</code> in <code className="font-mono">canvases/</code> or{" "}
          <code className="font-mono">.local/canvases/</code>.
        </p>
      ) : (
        <div className="-mx-2 flex flex-col">
          {boards.map((b) => (
            <Content.Row
              key={b.at}
              quiet
              drill
              leading={<LayoutTemplate className="size-3.5 text-muted-foreground/70" />}
              title={b.title || b.name}
              meta={`${b.source === "local" ? "draft · " : ""}${b.widgets}`}
              onClick={() => navigate(b.at)}
            />
          ))}
        </div>
      )}
    </Section>
  )
}

export default function HomePage() {
  const { address } = useTab()
  const { view: d } = useLive<Home>("/")
  const reopen = useHandle("reopen")

  if (!d) return null

  const empty = !d.name && !d.line && !d.started && d.rail.length === 0 && d.understood.length === 0
  const tone = d.final ? "ok" : d.standing === "shaping" ? "neutral" : "warn"

  return (
    <Frame.Sheet
      headerNav={
        <Header.Title status={empty ? undefined : tone} note={empty ? undefined : d.standing}>
          {d.name || "Imagine"}
        </Header.Title>
      }
      headerTools={<Header.Copy uri={address} />}
    >
      <Content.Prose wide>
        {empty ? (
          <p className="flex items-center gap-2 text-body text-muted-foreground">
            <Compass className="size-4 shrink-0" /> No direction yet: root names one when the session's work is first said.
          </p>
        ) : (
          <>
            {d.final ? (
              <div className="flex items-start gap-3 rounded-lg border border-success/40 bg-success/5 px-3 py-2.5">
                <Flag className="mt-0.5 size-4 shrink-0 text-success" />
                <div className="min-w-0 flex-1">
                  <p className="text-body text-foreground">
                    Final <span className="text-meta text-muted-foreground">· {when(d.final.t)}</span>
                  </p>
                  {d.final.note && <p className="mt-0.5 text-meta text-muted-foreground">{d.final.note}</p>}
                </div>
                {reopen && (
                  <Button variant="ghost" size="sm" disabled={reopen.pending} onClick={() => reopen.call()}>
                    <RotateCcw className="size-3.5" /> Reopen
                  </Button>
                )}
              </div>
            ) : (
              d.next.text && <Move next={d.next} />
            )}

            <FromTo started={d.started} line={d.line} />

            <div className="flex flex-col gap-6 md:grid md:grid-cols-[13rem_1fr] md:gap-8">
              {d.rail.length > 0 ? <Rail rail={d.rail} /> : <span />}
              <div className="flex min-w-0 flex-col gap-5">
                {d.understood.length > 0 && <Understood lines={d.understood} />}
                {d.open.length > 0 && (
                  <Section title="Not settled">
                    <ul className="flex flex-col gap-0.5">
                      {d.open.map((point) => (
                        <li key={point} className="flex gap-2 text-body text-foreground/90">
                          <span className="w-4 shrink-0 text-end font-medium text-warning">?</span>
                          {point}
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}
                {d.turns.length > 0 && <Turns turns={d.turns} />}
                <Finalize />
              </div>
            </div>
          </>
        )}

        <div className={cn(!empty && "border-t border-border/50 pt-5")}>
          <Boards boards={d.boards} broken={d.broken} />
        </div>
      </Content.Prose>
    </Frame.Sheet>
  )
}
