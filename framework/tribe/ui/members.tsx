// Who works in the session, as the person reads it: a page for each member, the shell's own at /members/NAME, opened from its
// face at the rail's foot: its name and how it stands in the bar every tab has, a lean profile under it (its face, since when, its framing
// as who it is, its task and what it left), then its inbox and its outbox as two feeds, newest on top, or one quiet line where
// neither holds mail. Root's page, at /members, also holds each open decision
// with its options, exhibits and stances, picked in one click and changeable until root closes it. The person reads there and
// picks, and writes nothing else.
import { useContext, useEffect, useMemo, useRef, useState } from "react"
import { Check, ExternalLink, Flag, Maximize2 } from "lucide-react"
import { Button } from "../../kit/components/button.tsx"
import { Dialog, DialogContent, DialogTitle } from "../../kit/components/dialog.tsx"
import { Tooltip, TooltipContent, TooltipTrigger } from "../../kit/components/tooltip.tsx"
import { cn } from "../../kit/cn.ts"
import { HeaderBar, HeaderTitle } from "../../kit/layouts/bars.tsx"
import { ContentEmpty } from "../../kit/layouts/content.tsx"
import type { StatusTone } from "../../kit/layouts/sidebar.tsx"
import { call, read } from "../../ui/client.ts"
import { ChangesContext } from "../../ui/tab.tsx"
import { Face } from "../../ui/face.tsx"
import {
  ago,
  EXHIBIT_SANDBOX,
  exhibitPage,
  keptDecisions,
  ROOT,
  stands,
  titled,
  waitingOn,
  waitsLine,
  type Decision,
  type ExhibitKind,
  type MemberDesk,
  type MembersView,
  type Option,
  type Said,
  type Stance,
} from "./members.ts"

/** How a member stands, as the dot beside its name in the page's bar. */
const TONE: Record<MemberDesk["state"], StatusTone> = { working: "ok", waiting: "warn", done: "neutral", stopped: "error" }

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
        <span className="mr-1 font-medium text-foreground/85">{titled(stance.by)}</span>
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
        {roots && <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-badge font-medium text-primary-foreground">root's pick</span>}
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
      <h2 className="text-large font-semibold text-foreground">{decision.question}</h2>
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
            <span className="font-medium">{titled(stance.by)}</span> backs none: {stance.text}
          </span>
        </div>
      ))}
    </section>
  )
}

const clock = (t: number) => (t ? new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "")

/** A text cut to a few lines until clicked. */
function Clamped({ text, lines, className }: { text: string; lines: string; className?: string }) {
  const [whole, setWhole] = useState(false)

  return (
    <button type="button" className={cn("block w-full text-start whitespace-pre-line", !whole && lines, className)} onClick={() => setWhole(!whole)}>
      {text}
    </button>
  )
}

/**
 * A message in a feed, a card of its own: the other side by face and name, when, and its text, cut until clicked. A retired
 * member is drawn without colour and opens no page, as it has none; a tooltip says why.
 */
export function Letter({ message, other, retired, fresh, go }: { message: Said; other: string; retired: boolean; fresh: boolean; go: (name: string) => void }) {
  const [whole, setWhole] = useState(false)
  const everyone = other === "all"

  return (
    <li data-letter={message.n} className={cn("rounded-lg px-3 py-2.5", fresh ? "bg-warning/8 ring-1 ring-warning/25" : "bg-foreground/[0.035]")}>
      <div className="flex items-center gap-1.5 text-meta">
        {everyone ? (
          <>
            <span className="size-4 shrink-0 rounded-full border border-dashed border-border" />
            <span className="font-medium text-foreground">everyone</span>
          </>
        ) : retired ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span data-retired={other} tabIndex={0} className="flex cursor-default items-center gap-1.5 grayscale">
                <Face name={other} size={16} className="opacity-70" />
                <span className="font-medium text-muted-foreground">{titled(other)}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top">Retired by root; what it said stays</TooltipContent>
          </Tooltip>
        ) : (
          <>
            <Face name={other} size={16} />
            <button type="button" className="font-medium text-foreground hover:underline" onClick={() => go(other)}>
              {titled(other)}
            </button>
          </>
        )}
        <span className="ml-auto text-muted-foreground/60 tabular-nums">{clock(message.t)}</span>
      </div>
      <button type="button" className={cn("mt-1 block w-full text-start text-body leading-relaxed text-foreground/90", whole ? "whitespace-pre-line" : "line-clamp-4")} onClick={() => setWhole(!whole)}>
        {message.text}
      </button>
    </li>
  )
}

/**
 * Which ends of a scrolled list have more beyond them, read again as it scrolls, changes size or its rows change (`rows`):
 * where the fade goes. It sets state only when an end changes: a fresh object on each read would draw the feed again and
 * again, and that endless drawing holds back every page switch the shell makes in a transition.
 */
function useEnds(rows: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [ends, setEnds] = useState({ above: false, below: false })

  useEffect(() => {
    const element = ref.current

    if (!element) return
    const measure = () => {
      const above = element.scrollTop > 1
      const below = element.scrollTop + element.clientHeight < element.scrollHeight - 1

      setEnds((was) => (was.above === above && was.below === below ? was : { above, below }))
    }
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(element)
    for (const child of element.children) observer.observe(child)
    element.addEventListener("scroll", measure, { passive: true })

    return () => {
      observer.disconnect()
      element.removeEventListener("scroll", measure)
    }
  }, [rows])

  return [ref, ends] as const
}

/** A feed of a member's mail, newest on top, in a card that scrolls on its own and fades where more lies beyond. */
function Feed({
  label,
  messages,
  other,
  seated,
  fresh,
  empty,
  go,
}: {
  label: string
  messages: Said[]
  other: (m: Said) => string
  /** Who still sits in the session: any other name in the mail was retired. */
  seated: Set<string>
  fresh?: Set<number>
  empty: string
  go: (name: string) => void
}) {
  const [ref, ends] = useEnds(messages.length)

  return (
    <section data-feed={label.toLowerCase()} className="flex h-[28rem] min-h-0 flex-col rounded-xl border border-border/70 md:h-auto">
      <h2 className="flex shrink-0 items-baseline gap-1.5 px-4 pt-3 pb-2 text-meta font-medium text-muted-foreground">
        {label}
        {messages.length > 0 && <span className="tabular-nums">{messages.length}</span>}
      </h2>
      <div
        ref={ref}
        className={cn(
          "no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 pb-3",
          ends.above && ends.below ? "mask-y-from-[calc(100%-28px)]" : ends.above ? "mask-t-from-[calc(100%-28px)]" : ends.below && "mask-b-from-[calc(100%-28px)]"
        )}
      >
        {messages.length === 0 ? (
          <ContentEmpty>{empty}</ContentEmpty>
        ) : (
          <ol className="flex flex-col gap-2">
            {[...messages].reverse().map((message) => (
              <Letter key={message.n} message={message} other={other(message)} retired={other(message) !== "all" && !seated.has(other(message))} fresh={fresh?.has(message.n) ?? false} go={go} />
            ))}
          </ol>
        )}
      </div>
    </section>
  )
}

/**
 * A member's page, the whole height of the content: a lean profile on top (its face, name and how it stands, its framing as
 * who it is, its task and what it left; on root's, the decisions that wait on the person), then its inbox on the left and its
 * outbox on the right, each a feed with the newest on top; stacked where the page is narrow.
 */
export function MembersPage({
  view,
  route,
  live,
  refuse,
  go,
}: {
  view: MembersView | undefined
  route: string
  live: boolean
  refuse: (reason: string) => void
  /** Shows a member's page. */
  go: (name: string) => void
}) {
  const now = useNow(live)
  const focus = route.replace(/^\//, "")
  const decided = /^decisions\/(\d+)$/.exec(focus)?.[1]
  const name = view?.members.some((member) => member.name === focus) ? focus : ROOT
  const row = view?.members.find((member) => member.name === name)
  const desk = useRead<MemberDesk>(row?.at, live)
  const mail = useRead<{ messages: Said[] }>(row && `${row.at}/mail`, live)?.messages ?? []
  const open = (view?.decisions ?? []).map((it) => it.at)
  const [drawn, setDrawn] = useState<string[]>([])
  const key = open.join(" ")

  // What was drawn stays drawn while the person is here; on leaving, the page forgets what root closed.
  useEffect(() => setDrawn((before) => (live ? keptDecisions(before, open) : open)), [live, key])

  if (!view || !row) return null

  const root = name === ROOT
  const waits = waitingOn(view.decisions)
  const decisions = root ? (live ? keptDecisions(drawn, open) : open) : []
  const inbox = mail.filter((message) => message.from !== name)
  const outbox = mail.filter((message) => message.from === name)
  const seated = new Set(view.members.map((member) => member.name))
  const fresh = new Set(inbox.slice(inbox.length - row.unread).map((message) => message.n))
  const about = [
    ...(desk?.task ? [{ label: "Task", text: desk.task }] : []),
    ...(row.note ? [{ label: row.state === "waiting" ? `Waits on ${titled(row.on)}` : "Left", text: row.note }] : []),
  ]

  const quiet = inbox.length === 0 && outbox.length === 0

  return (
    <div data-page="member" data-member={name} className="flex h-full min-h-0 flex-col">
      <HeaderBar label="Member">
        <HeaderTitle status={root ? (waits ? "warn" : undefined) : TONE[row.state]} note={root ? (waits ? waitsLine(waits) : "nothing waits on you") : stands(row)}>
          {titled(name)}
        </HeaderTitle>
      </HeaderBar>
      <div className={cn("min-h-0 flex-1 overflow-y-auto", !quiet && "md:overflow-hidden")}>
        <div className={cn("mx-auto flex min-h-full max-w-5xl flex-col gap-4 px-6 py-5", !quiet && "md:h-full")}>
          <header className="flex shrink-0 items-start gap-3.5">
            <Face name={name} size={44} state={root ? undefined : row.state} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap gap-x-2 text-meta text-muted-foreground">
                {!root && row.since > 0 && <span>{ago(row.since, now)}</span>}
                {row.model && <span className="font-mono">{row.model}</span>}
              </p>
              {desk?.framing && <Clamped text={desk.framing} lines="line-clamp-2" className="mt-1 max-w-prose text-body leading-snug text-foreground/85" />}
              {about.map((it) => (
                <div key={it.label} className="mt-1 flex max-w-prose gap-2 text-body">
                  <span className="shrink-0 text-muted-foreground">{it.label}</span>
                  <Clamped text={it.text} lines="line-clamp-1" className="min-w-0 leading-snug text-foreground/85" />
                </div>
              ))}
            </div>
          </header>
          {decisions.length > 0 && (
            <div className="flex shrink-0 flex-col gap-3">
              {decisions.map((at) => (
                <DecisionCard key={at} at={at} live={live} focused={decided === at.split("/").at(-1)} refuse={refuse} />
              ))}
            </div>
          )}
          {quiet ? (
            // No mail either way: one quiet line where two empty feeds would stand.
            <div data-feeds="none" className="flex min-h-40 flex-1">
              <ContentEmpty>No mail yet: nothing said to {root ? "root" : titled(name)}, and nothing said by it.</ContentEmpty>
            </div>
          ) : (
            <div className="grid gap-4 md:min-h-0 md:flex-1 md:grid-cols-2">
              <Feed label="Inbox" messages={inbox} other={(m) => m.from} seated={seated} fresh={fresh} empty="Nothing said to it yet." go={go} />
              <Feed label="Outbox" messages={outbox} other={(m) => m.to} seated={seated} empty="It has said nothing yet." go={go} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
