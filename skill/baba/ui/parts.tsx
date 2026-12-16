// Atoms the baba's pages are drawn with: the switch between its two top places, Skills and Settings, and for every
// magnification level of the microscope the quiet kicker that names a level's grain, the one row that zooms in, an inline
// Markdown run, the flag toggle, a clamped paragraph, and the reading column they share.
import { createContext, useContext, useState, type ReactNode } from "react"
import { RotateCcwIcon, XIcon } from "lucide-react"
import { Content, cn, Header } from "babavoss/ui"
import { useLive, useTab } from "babavoss/ui"
import type { GateKind, SourceAnchor } from "../src/baba.ts"
import { paths, type Section } from "../src/zoom.ts"

/** One of the root's own places, as this baba's / names it. */
export type Place = { at: string; title: string }

/** The root's places, Skills and Settings, as this baba's / names them: one switch, in the same spot on both headers. */
export function Places({ meta, note }: { meta?: ReactNode; note?: ReactNode }) {
  const { view } = useLive<{ places?: Place[] }>("/")

  return <PlaceSwitch places={view?.places ?? []} meta={meta} note={note} />
}

/** The switch between the places given, marking the one the tab stands in. */
export function PlaceSwitch({ places, meta, note }: { places: readonly Place[]; meta?: ReactNode; note?: ReactNode }) {
  const { route, navigate } = useTab()
  const here = places.find((place) => route === place.at || route.startsWith(`${place.at}/`)) ?? places[0]

  return (
    <>
      <Header.Segments
        label="Babavoss"
        options={places.map((place) => ({ id: place.at, label: place.title }))}
        value={here?.at ?? ""}
        set={(to) => to !== here?.at && navigate(to)}
      />
      <Header.Title meta={meta} note={note}>
        <span className="sr-only">{here?.title}</span>
      </Header.Title>
    </>
  )
}

/** The routes a zoom-out came from: the row that leads back there is marked, so the eye lands where it left. */
export const CameFromContext = createContext<ReadonlySet<string>>(new Set())

/** One line of promptware text, with its code and emphasis drawn. */
export const Run = ({ text, className }: { text: string; className?: string }) => <Content.Markdown inline text={text} className={className} />

/** The one measure every level is read in, so zooming changes the grain and never the place. */
export const Column = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn("mx-auto flex w-full max-w-2xl flex-col gap-6", className)}>{children}</div>
)

/** A stack of rows, bled so a row's hover ground stands outside the text's edge. */
export const Rows = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn("-mx-2 flex flex-col", className)}>{children}</div>
)

/** What the person flagged to rethink reads struck, in the flag's own colour. */
export const STRUCK = "text-muted-foreground line-through decoration-destructive/60"

export function Kicker({ tone = "text-muted-foreground", className, children }: { tone?: string; className?: string; children: ReactNode }) {
  return <span className={cn("text-badge font-semibold tracking-wider uppercase", tone, className)}>{children}</span>
}

/** A group's head: its name, and how many it holds. */
export function Head({ title, count, tone, children }: { title: ReactNode; count?: number; tone?: string; children?: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 pb-1">
      <Kicker tone={tone}>{title}</Kicker>
      {count !== undefined && <span className="font-mono text-badge text-muted-foreground/70 tabular-nums">{count}</span>}
      {children !== undefined && <span className="ml-auto flex items-center gap-1">{children}</span>}
    </div>
  )
}

/** A row's label, set in one fixed column so a level's rows read down as a table of what each is. */
export function Label({ tone = "text-muted-foreground/80", children }: { tone?: string; children: ReactNode }) {
  return <span className={cn("w-14 shrink-0 font-mono text-badge tracking-wide uppercase", tone)}>{children}</span>
}

/** A framing's gate as its row's label: a skill's gates read down as its topology, two always-loaded ones in amber. */
export function Gate({ gate, colliding }: { gate: GateKind; colliding?: boolean }) {
  return <Label tone={gate === "always" ? (colliding ? "text-warning" : "text-foreground/80") : undefined}>{gate}</Label>
}

export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring"
const GROUND = "group relative flex rounded-md transition-colors hover:bg-foreground/[0.04] has-[[data-zoom-row]:focus-visible]:bg-foreground/[0.06]"
const REVEALED = "opacity-0 transition-opacity group-hover:opacity-100 group-has-[[data-zoom-row]:focus-visible]:opacity-100"

/**
 * The one way in: a row that zooms a level deeper on its route. It reads as a line of text, with no chevron and no rule,
 * until the pointer or the arrow keys reach it. `action` is a sibling control (a flag), never nested in the row's own button.
 */
export function ZoomRow({
  to,
  leading,
  title,
  subtitle,
  meta,
  action,
  struck,
  hint,
  className,
}: {
  to: string
  leading?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  action?: ReactNode
  struck?: boolean
  hint?: string
  className?: string
}) {
  const { navigate } = useTab()
  const last = useContext(CameFromContext).has(to)

  return (
    <div className={cn(GROUND, last && "bg-foreground/[0.04]", className)}>
      <button
        type="button"
        data-zoom-row=""
        data-route={to}
        title={hint}
        onClick={() => navigate(to)}
        className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-2.5 rounded-md px-2 py-1.5 text-start outline-none"
      >
        {leading}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className={cn("truncate text-body", struck ? STRUCK : "text-foreground")}>{title}</span>
          {subtitle !== undefined && <span className="truncate text-meta text-muted-foreground">{subtitle}</span>}
        </span>
        {meta !== undefined && <span className="shrink-0 self-center font-mono text-meta text-muted-foreground tabular-nums">{meta}</span>}
        {action !== undefined && <span aria-hidden className="w-5 shrink-0" />}
      </button>
      {action !== undefined && <span className="absolute top-1/2 right-2 flex -translate-y-1/2">{action}</span>}
    </div>
  )
}

/** The person's mark on what to rethink: plain once set, and until then unseen in a row before the row is reached (`quiet`). */
export function FlagToggle({ flagged, label, quiet = true, onToggle }: { flagged: boolean; label: string; quiet?: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={flagged}
      aria-label={flagged ? `Clear the flag on ${label}` : `Flag ${label} to rethink`}
      title={flagged ? "Clear flag" : "Flag to rethink"}
      onClick={onToggle}
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors outline-none hover:bg-foreground/[0.08] hover:text-foreground",
        "focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
        flagged ? "text-destructive" : cn("text-muted-foreground/70", quiet && REVEALED),
      )}
    >
      {flagged ? <RotateCcwIcon aria-hidden className="size-3" /> : <XIcon aria-hidden className="size-3" />}
    </button>
  )
}

/** Where a framing or a primitive is grounded, as the way into that line of its file. */
export function Anchor({ slug, source }: { slug: string; source: SourceAnchor }) {
  const { navigate } = useTab()
  const to = paths.source(slug, source.file, source.line)

  return (
    <button
      type="button"
      title="Zoom into the grounded line"
      onClick={() => navigate(to)}
      className={cn("rounded-sm font-mono text-badge text-muted-foreground tabular-nums hover:text-foreground hover:underline", RING)}
    >
      {source.file.replace(/^references\//, "")}
      {source.line === undefined ? "" : `:${source.line}`}
    </button>
  )
}

/** A paragraph cut to a line or two until it is asked for whole. */
export function Clamp({ text, lines = 2, className }: { text: string; lines?: 1 | 2; className?: string }) {
  const [whole, setWhole] = useState(false)

  return (
    <button
      type="button"
      aria-expanded={whole}
      onClick={() => setWhole(!whole)}
      className={cn("block w-full rounded-sm text-start", RING, !whole && (lines === 1 ? "line-clamp-1" : "line-clamp-2"), className)}
    >
      <Run text={text} />
    </button>
  )
}

/** Toggles the person's flag on a framing or a primitive of the skill. */
export function useFlag(slug: string): (section: "framing" | Section, id: string) => void {
  const { call } = useTab()

  return (section, id) => void call(`/skills/${slug}`, "flag", { slug, section, id })
}

/** A stance's first sentence: the shift it names, without what elaborates it. */
export function firstSentence(text: string): string {
  const cut = /^(.+?[.!?])\s+(?=[A-Z`"“(])/.exec(text)

  return cut ? cut[1]! : text
}

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
