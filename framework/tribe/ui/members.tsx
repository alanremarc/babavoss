// Who works in the session, as the person glances at it. The logo button leads the tab strip: it counts the decisions
// that wait on the person until each is picked, and opens a popover of each member's face, name and how it stands. The
// members page, the shell's own place at /members, holds each open decision with its options, exhibits and stances,
// picked in one click and changeable until root closes it; then each member's sheet: its framing whole, its task, its
// last note, and the mail to it and by it. The person reads there and picks, and writes nothing else.
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Check, ExternalLink, Flag, Maximize2 } from "lucide-react"
import { Button } from "../../kit/components/button.tsx"
import { Dialog, DialogContent, DialogTitle } from "../../kit/components/dialog.tsx"
import { Popover, PopoverContent, PopoverTrigger } from "../../kit/components/popover.tsx"
import { cn } from "../../kit/cn.ts"
import { call, read } from "../../ui/client.ts"
import { ChangesContext } from "../../ui/tab.tsx"
import { Face } from "./face.tsx"
import {
  ago,
  EXHIBIT_SANDBOX,
  exhibitPage,
  keptDecisions,
  NO_MEMBERS,
  others,
  ROOT,
  stands,
  standing,
  waitingOn,
  waitsLine,
  type Decision,
  type ExhibitKind,
  type MemberDesk,
  type MemberRow,
  type MembersView,
  type Option,
  type Said,
  type Stance,
} from "./members.ts"
import { tabId } from "./rail.tsx"

/** Now, again each half minute while shown: what "since" is counted from. */
function useNow(live = true) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!live) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)

    return () => clearInterval(timer)
  }, [live])

  return now
}

/** The view at a path, read again on each change of the session while `live`; undefined until read, or where there is none. */
function useRead<V>(path: string | undefined, live: boolean): V | undefined {
  const stream = useContext(ChangesContext)
  const [view, setView] = useState<V>()

  useEffect(() => {
    if (!path || !live) return
    let stopped = false
    const get = () =>
      void read<V>(path)
        .then((next) => !stopped && setView(next))
        .catch(() => !stopped && setView(undefined))

    get()
    const stop = stream.subscribe(get)

    return () => {
      stopped = true
      stop()
    }
  }, [path, live, stream])

  return view
}

/** The logo: the Baba Voss mark, two eyes cut from a disc. */
function Mark() {
  return (
    <svg viewBox="0 0 100 100" className="size-4" aria-hidden>
      <mask id="baba-eyes">
        <rect width="100" height="100" fill="#fff" />
        <circle cx="33" cy="50" r="13" fill="#000" />
        <circle cx="67" cy="50" r="13" fill="#000" />
      </mask>
      <circle cx="50" cy="50" r="50" fill="currentColor" mask="url(#baba-eyes)" />
    </svg>
  )
}

/** The popover's body: the decisions that wait, then root and each member by face, name and how it stands; or that root works alone. */
export function Roster({ view, now, go }: { view: MembersView; now: number; go: (route: string) => void }) {
  const waits = waitingOn(view.decisions)
  const members = others(view.members)
  const root = view.members.find((member) => member.name === ROOT)

  return (
    <div data-slot="members-roster" className="flex flex-col">
      {waits > 0 && (
        <button
          type="button"
          data-row="decisions"
          onClick={() => go("/")}
          className="mb-1 flex items-center gap-2 rounded-md bg-warning/12 px-2 py-1.5 text-start text-body font-medium text-foreground hover:bg-warning/20 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
        >
          <span className="grid size-5 shrink-0 place-items-center rounded-full bg-warning text-meta font-semibold text-background tabular-nums">{waits}</span>
          {waitsLine(waits)}
        </button>
      )}
      {members.length === 0 ? (
        <p data-row="empty" className="px-2 py-3 text-center text-body text-muted-foreground">
          {NO_MEMBERS}
        </p>
      ) : (
        [...(root ? [root] : []), ...members].map((member) => (
          <button
            key={member.name}
            type="button"
            data-row="member"
            data-member={member.name}
            onClick={() => go(`/${member.name}`)}
            className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-start hover:bg-foreground/6 focus-visible:bg-foreground/6 focus-visible:outline-none"
          >
            <Face name={member.name} size={22} />
            <span className="min-w-0 flex-1 truncate text-body font-medium text-foreground">{member.name}</span>
            <span className={cn("shrink-0 text-meta tabular-nums", member.state === "stopped" ? "text-destructive" : member.state === "waiting" ? "text-foreground" : "text-muted-foreground")}>
              {standing(member, now)}
            </span>
          </button>
        ))
      )}
    </div>
  )
}

/** The logo button, first in the tab strip: the count of what waits on the person, and the members in a popover. */
export function MembersButton({ view, active, go }: { view: MembersView | undefined; active: boolean; go: (route: string) => void }) {
  const [open, setOpen] = useState(false)
  const now = useNow(open)
  const waits = view ? waitingOn(view.decisions) : 0
  const label = waits ? `Members. ${waitsLine(waits)}` : "Members"

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          id={tabId("members")}
          data-slot="rail-members"
          aria-label={label}
          title={label}
          data-active={active || undefined}
          className="relative ml-2 grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-foreground/80 outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-ring/60 data-[active]:bg-foreground/11 data-[active]:text-foreground data-[state=open]:bg-foreground/11"
        >
          <Mark />
          {waits > 0 && (
            <span
              data-count={waits}
              className="absolute -top-0.5 -right-1 grid h-3.5 min-w-3.5 place-items-center rounded-full bg-warning px-[3px] text-[9px] leading-none font-semibold text-background tabular-nums ring-2 ring-sidebar"
            >
              {waits}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-80 gap-0 p-1.5">
        {view ? (
          <Roster
            view={view}
            now={now}
            go={(route) => {
              setOpen(false)
              go(route)
            }}
          />
        ) : (
          <p className="px-2 py-3 text-center text-body text-muted-foreground">Reading…</p>
        )}
        <div className="mt-1 border-t border-border/60 pt-1">
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              go("/")
            }}
            className="w-full rounded-md px-2 py-1.5 text-start text-meta text-muted-foreground hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/6 focus-visible:outline-none"
          >
            Open the members page
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** The theme's own colours, handed to an exhibit's frame: a drawing that uses them follows the person's theme. */
function palette() {
  const css = getComputedStyle(document.documentElement)
  const of = (name: string) => css.getPropertyValue(name).trim()

  return `--bg:${of("--background")};--fg:${of("--foreground")};--muted:${of("--muted-foreground")};--line:${of("--border")};--ok:${of("--success")};--warn:${of("--warning")};--bad:${of("--destructive")};--accent:${of("--primary")}`
}

type Kind = ExhibitKind | "link"

/** What shows an option: a drawing or a page in a sandboxed frame that cannot reach the session, or a link to something running. */
function Exhibit({ at, k, live }: { at: string; k: number; live: boolean }) {
  const view = useRead<{ kind: Kind; body: string }>(`${at}/exhibits/${k}`, live)
  const [large, setLarge] = useState(false)
  const kind = view?.kind
  const body = view?.body
  const doc = useMemo(() => (kind && body !== undefined && kind !== "link" ? { small: exhibitPage(kind, body, true, palette()), large: exhibitPage(kind, body, false, palette()) } : undefined), [kind, body])

  if (!view) return <div className="h-28 rounded-md bg-foreground/4" />
  if (view.kind === "link") {
    return (
      <a href={view.body} target="_blank" rel="noreferrer" className="flex h-28 items-center justify-center gap-1.5 rounded-md bg-foreground/4 text-meta text-foreground hover:bg-foreground/8">
        Open it running <ExternalLink className="size-3.5" />
      </a>
    )
  }

  const sandbox = EXHIBIT_SANDBOX[view.kind]

  return (
    <>
      <div className="group relative overflow-hidden rounded-md border border-border/50">
        <iframe title={`Option ${k}, shown`} data-exhibit={k} sandbox={sandbox} referrerPolicy="no-referrer" srcDoc={doc?.small} className="pointer-events-none block h-28 w-full border-0" />
        <button
          type="button"
          aria-label="Enlarge"
          className="absolute top-1 right-1 rounded-sm bg-background/80 p-1 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100"
          onClick={() => setLarge(true)}
        >
          <Maximize2 className="size-3.5" />
        </button>
      </div>
      <Dialog open={large} onOpenChange={setLarge}>
        <DialogContent className="w-[min(64rem,92vw)] max-w-none sm:max-w-none">
          <DialogTitle className="sr-only">Option {k}, shown</DialogTitle>
          <iframe title={`Option ${k}, enlarged`} sandbox={sandbox} referrerPolicy="no-referrer" srcDoc={doc?.large} className="block h-[70vh] w-full rounded-md border-0" />
        </DialogContent>
      </Dialog>
    </>
  )
}

/** A member's stance on an option, in its own words, under its face. */
function StanceLine({ stance }: { stance: Stance }) {
  return (
    <div className="flex gap-2 text-meta leading-snug">
      <Face name={stance.by} size={16} className="mt-px" />
      <p className="min-w-0 text-muted-foreground">
        <span className="mr-1 font-medium text-foreground/85">{stance.by}</span>
        {stance.text}
      </p>
    </div>
  )
}

function OptionCard({ decision, option, pick, live }: { decision: Decision; option: Option; pick: () => void; live: boolean }) {
  const shut = decision.closed
  const roots = decision.recommend === option.k
  const mine = decision.picked === option.k

  return (
    <div data-option={option.k} className={cn("flex min-w-0 flex-col gap-2 rounded-lg border bg-background p-2.5", mine ? "border-success" : roots ? "border-primary/70" : "border-border/70")}>
      <div className="flex items-center gap-1.5">
        <span className="min-w-0 truncate text-body font-medium text-foreground">{option.label}</span>
        {roots && <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[10px] font-medium text-primary-foreground">root's pick</span>}
      </div>
      {option.exhibit && <Exhibit at={decision.at} k={option.k} live={live} />}
      <ul className="space-y-0.5 text-meta">
        {option.gains.map((gain) => (
          <li key={`+${gain}`} className="flex gap-1.5">
            <span className="font-medium text-success">+</span>
            <span className="text-foreground/85">{gain}</span>
          </li>
        ))}
        {option.costs.map((cost) => (
          <li key={`-${cost}`} className="flex gap-1.5">
            <span className="font-medium text-destructive">−</span>
            <span className="text-foreground/85">{cost}</span>
          </li>
        ))}
      </ul>
      {option.stances.map((stance) => (
        <StanceLine key={stance.by} stance={stance} />
      ))}
      <Button variant={mine ? "secondary" : roots && !shut ? "default" : "outline"} size="sm" className="mt-auto" disabled={mine || shut} onClick={pick}>
        {mine ? (
          <>
            <Check className="size-3.5" /> Your pick
          </>
        ) : (
          "Pick this"
        )}
      </Button>
    </div>
  )
}

/**
 * An open decision: its question and what it blocks, its options side by side. A pick changes nothing's place: the card stays as it is
 * until root closes it, so a second click lands where the first did and never on another decision.
 */
function DecisionCard({ at, live, focused, refuse }: { at: string; live: boolean; focused: boolean; refuse: (reason: string) => void }) {
  const decision = useRead<Decision>(at, live)
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (focused && decision) ref.current?.scrollIntoView({ block: "nearest" })
  }, [focused, decision])

  if (!decision) return null

  const picked = decision.options[decision.picked - 1]
  const pick = (k: number) => void call(decision.at, "pick", { n: decision.n, option: k }).then((answer) => answer.outcome === "refused" && refuse(answer.reason))

  return (
    <section
      ref={ref}
      data-decision={decision.n}
      data-picked={decision.picked || undefined}
      data-closed={decision.closed || undefined}
      className={cn("rounded-xl border bg-foreground/2 p-4", decision.closed ? "border-border/40 opacity-60" : picked ? "border-border/50" : focused ? "border-warning/70" : "border-border/70")}
    >
      <h2 className="text-[15px] leading-snug font-semibold text-foreground">{decision.question}</h2>
      {decision.closed ? (
        <p className="mt-0.5 flex items-center gap-1.5 text-meta text-muted-foreground">
          <Check className="size-3.5 shrink-0" />
          {picked ? `Closed by root. You picked ${picked.label}.` : "Closed by root with no pick."}
        </p>
      ) : picked ? (
        <p className="mt-0.5 flex items-center gap-1.5 text-meta text-muted-foreground">
          <Check className="size-3.5 shrink-0 text-success" />
          You picked {picked.label}. Root acts on it next; pick another to change it.
        </p>
      ) : (
        decision.blocks && <p className="mt-0.5 text-meta text-warning">blocks: {decision.blocks}</p>
      )}
      <div className="mt-3 grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(15rem, 100%), 1fr))" }}>
        {decision.options.map((option) => (
          <OptionCard key={option.k} decision={decision} option={option} pick={() => pick(option.k)} live={live} />
        ))}
      </div>
      {decision.against.map((stance) => (
        <div key={stance.by} className="mt-2.5 flex items-center gap-2 text-body text-warning">
          <Flag className="size-3 shrink-0" />
          <Face name={stance.by} size={16} />
          <span className="min-w-0">
            <span className="font-medium">{stance.by}</span> backs none: {stance.text}
          </span>
        </div>
      ))}
    </section>
  )
}

const clock = (t: number) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "")

/** A message on a sheet: who said it to whom, when, and its text, cut until clicked. */
function Mail({ message }: { message: Said }) {
  const [whole, setWhole] = useState(false)

  return (
    <li className="flex gap-2.5 py-1.5">
      <Face name={message.from} size={18} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5 text-meta">
          <span className="font-medium text-foreground">{message.from}</span>
          <span className="text-muted-foreground">to {message.to === "all" ? "everyone" : message.to}</span>
          <span className="text-muted-foreground/60 tabular-nums">{clock(message.t)}</span>
        </div>
        <button type="button" className={cn("block w-full text-start text-body leading-relaxed text-foreground/90", whole ? "whitespace-pre-line" : "line-clamp-3")} onClick={() => setWhole(!whole)}>
          {message.text}
        </button>
      </div>
    </li>
  )
}

/** A text cut to a few lines until clicked. */
function Clamped({ text, lines, className }: { text: string; lines: string; className?: string }) {
  const [whole, setWhole] = useState(false)

  return (
    <button type="button" className={cn("block w-full text-start whitespace-pre-line", !whole && lines, className)} onClick={() => setWhole(!whole)}>
      {text}
    </button>
  )
}

const MAIL_SHOWN = 6

/** A member's sheet: who it is, its framing whole, its task, its last note, and the mail to it and by it. */
function Sheet({ row, now, live, focused }: { row: MemberRow; now: number; live: boolean; focused: boolean }) {
  const desk = useRead<MemberDesk>(row.at, live)
  const mail = useRead<{ messages: Said[] }>(`${row.at}/mail`, live)?.messages ?? []
  const [all, setAll] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const shown = all ? mail : mail.slice(-MAIL_SHOWN)

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "start" })
  }, [focused])

  return (
    <section
      ref={ref}
      data-sheet={row.name}
      className={cn("flex min-w-0 scroll-mt-4 flex-col gap-3 rounded-xl border bg-foreground/2 p-4", focused ? "border-primary/60 ring-2 ring-primary/20" : "border-border/70")}
    >
      <header className="flex items-center gap-3">
        <Face name={row.name} size={40} state={row.state} />
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-foreground">{row.name}</h3>
          <p className="flex flex-wrap gap-x-2 text-meta text-muted-foreground">
            <span className={cn(row.state === "stopped" && "text-destructive", row.state === "waiting" && "text-foreground", row.state === "working" && "text-success")}>{stands(row)}</span>
            {row.since > 0 && <span>{ago(row.since, now)}</span>}
            {row.model && <span className="font-mono">{row.model}</span>}
            {row.unread > 0 && <span className="text-muted-foreground">{row.unread} unread</span>}
          </p>
        </div>
      </header>
      {desk?.framing && <p className="text-body leading-snug whitespace-pre-line text-foreground/90">{desk.framing}</p>}
      {desk?.task && (
        <Field label="Task">
          <Clamped text={desk.task} lines="line-clamp-4" className="text-body leading-snug text-foreground/85" />
        </Field>
      )}
      {row.note && (
        <Field label={row.state === "waiting" ? `What it waits on ${row.on} for` : "What it left"}>
          <Clamped text={row.note} lines="line-clamp-5" className="text-body leading-snug text-foreground/85" />
        </Field>
      )}
      <Field label={`Mail${mail.length ? ` · ${mail.length}` : ""}`}>
        {mail.length === 0 ? (
          <p className="text-body text-muted-foreground">Nothing said to it or by it yet.</p>
        ) : (
          <>
            {mail.length > shown.length && (
              <button type="button" className="text-meta text-muted-foreground underline hover:text-foreground" onClick={() => setAll(true)}>
                {mail.length - shown.length} earlier
              </button>
            )}
            <ol className="divide-y divide-border/40">
              {shown.map((message) => (
                <Mail key={message.n} message={message} />
              ))}
            </ol>
          </>
        )}
      </Field>
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{label}</p>
      {children}
    </div>
  )
}

/** The members page: each open decision in the order raised, then each member's sheet, root first. */
export function MembersPage({ view, route, live, refuse }: { view: MembersView | undefined; route: string; live: boolean; refuse: (reason: string) => void }) {
  const now = useNow(live)
  const open = (view?.decisions ?? []).map((it) => it.at)
  const [drawn, setDrawn] = useState<string[]>([])
  const key = open.join(" ")

  // What was drawn stays drawn while the person is here; on leaving, the page forgets what root closed.
  useEffect(() => setDrawn((before) => (live ? keptDecisions(before, open) : open)), [live, key])

  if (!view) return null

  const focus = route.replace(/^\//, "")
  const decided = /^decisions\/(\d+)$/.exec(focus)?.[1]
  const waits = waitingOn(view.decisions)
  const decisions = live ? keptDecisions(drawn, open) : open
  const root = view.members.find((member) => member.name === ROOT)
  const members = [...(root ? [root] : []), ...others(view.members)]

  return (
    <div data-page="members" className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 p-5">
        <div className="flex items-baseline gap-2">
          <h1 className="text-[17px] font-semibold text-foreground">Members</h1>
          <span className={cn("text-body", waits ? "text-warning" : "text-muted-foreground")}>{waits ? waitsLine(waits) : "nothing waits on you"}</span>
        </div>
        {decisions.map((at) => (
          <DecisionCard key={at} at={at} live={live} focused={decided === at.split("/").at(-1)} refuse={refuse} />
        ))}
        {others(view.members).length === 0 && <p className="rounded-xl border border-dashed border-border/60 px-4 py-6 text-center text-body text-muted-foreground">{NO_MEMBERS}</p>}
        <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(26rem, 100%), 1fr))" }}>
          {members.map((member) => (
            <Sheet key={member.name} row={member} now={now} live={live} focused={focus === member.name} />
          ))}
        </div>
      </div>
    </div>
  )
}
