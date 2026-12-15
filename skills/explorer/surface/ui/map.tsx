// A map, read as blast read it: a change as a story, one file at a time. The sidebar is the story from far: the whole
// change, what is not committed, then each commit, newest first; the picked step shows its why (its body, else what it
// adds to the changelog) and its files as a dense tree with heat. The main area is one file's diff, whole: unified, both
// sides' line numbers, highlighted, long lines wrapped under themselves, the tokens a twin line changed marked, a hunk's
// skipped lines opened by a click, drawn only where it is on screen. Keys: j k file, n p hunk, [ ] step (from an open
// file, the next step that touches it). A file is opened at a line too (`path:N`), marked. Agents read the map, its
// rings and its reach through `baba`.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"
import { Content, Frame, Header, cn } from "babavoss/kit"
import { useLive, useTab } from "babavoss/ui"
import type { Line, Noted } from "../src/git.ts"
import { escapeHtml as escaped, highlightLines, languageOf } from "./highlight.ts"
import { atLine, marked, rowsOf, wrapped, type Row } from "./rows.ts"

const ago = (t: number, now: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000))

  return !t ? "" : s < 60 ? "now" : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`
}

function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)

    return () => clearInterval(timer)
  }, [ms])

  return now
}

/** The disclosure mark: a chevron that turns down while what it folds is open. */
const Chevron = ({ open, className }: { open: boolean; className?: string }) => (
  <ChevronRight aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90", className)} />
)

type Brief = { at: string; name: string; standing: "reading" | "read" | "unread"; base?: string; files?: number }
type Step = { id: string; kind: "all" | "wip" | "commit"; summary: string; body: string; noted?: Noted; t: number; files: number; plus: number; minus: number }
type Story = { name: string; base: string; said: string; first: string[]; steps: Step[] }
type File = { path: string; from?: string; moved?: string; status: "added" | "modified" | "deleted" | "renamed"; plus: number; minus: number }
type Diff = { path: string; step: string; status: File["status"]; plus: number; minus: number; lines: Line[]; before: string; after: string }
type Tree = { name: string; path: string; file?: File; children: Tree[]; plus: number; minus: number }

/** A screen line's height, in px: a diff row is one, or as many as its text wraps to. */
const ROW = 18
/** Rows drawn above and below the screen, so a fast scroll never shows a blank. */
const OVER = 30
const STATUS: Record<File["status"], { letter: string; tone: string }> = {
  added: { letter: "A", tone: "text-success" },
  modified: { letter: "M", tone: "text-warning" },
  deleted: { letter: "D", tone: "text-destructive" },
  renamed: { letter: "R", tone: "text-info" },
}
/** Heat in three steps, on the step's own scale by rank in lines: the few that burn, a warm few, and the rest. */
const HEAT = ["bg-destructive", "bg-warning", "bg-foreground/15"]
const BURNING = 3
const WARM = 0.2
/** A commit body as its paragraphs: git's lines are wrapped by hand, so a single line break is a space. */
const unwrapped = (body: string) => body.replace(/([^\n])\n(?=[^\n\s-*])/g, "$1 ")

/** A step's files as a tree: directories first, a directory with one directory and nothing else folded into it. */
function treeOf(files: File[]): Tree[] {
  const root: Tree = { name: "", path: "", children: [], plus: 0, minus: 0 }

  for (const file of files) {
    let at = root

    root.plus += file.plus
    root.minus += file.minus
    for (const [i, name] of file.path.split("/").entries()) {
      const path = file.path.split("/").slice(0, i + 1).join("/")
      const leaf = path === file.path
      let next = at.children.find((child) => child.name === name && !child.file === !leaf)

      if (!next) {
        next = { name, path, children: [], plus: 0, minus: 0, ...(leaf && { file }) }
        at.children.push(next)
      }
      next.plus += file.plus
      next.minus += file.minus
      at = next
    }
  }

  const tidy = (node: Tree): Tree => {
    let it = node

    while (!it.file && it.children.length === 1 && !it.children[0]!.file) {
      const only = it.children[0]!

      it = { ...only, name: it.name ? `${it.name}/${only.name}` : only.name }
    }

    return { ...it, children: it.children.map(tidy).sort((a, b) => Number(!!a.file) - Number(!!b.file) || a.name.localeCompare(b.name)) }
  }

  return tidy(root).children
}

/** The files of a tree in the order it shows them. */
const order = (nodes: Tree[]): string[] => nodes.flatMap((node) => (node.file ? [node.path] : order(node.children)))

/** Each file's heat step on this step's own scale, by its rank in lines. */
const heats = (files: File[]) => {
  const ranked = [...files].sort((a, b) => b.plus + b.minus - (a.plus + a.minus))

  return new Map(ranked.map((file, rank) => [file.path, rank < BURNING ? 0 : rank / ranked.length < WARM ? 1 : 2]))
}

const Counts = ({ plus, minus, className }: { plus: number; minus: number; className?: string }) => (
  <span className={cn("shrink-0 font-mono text-badge tabular-nums", className)}>
    <span className="text-success">+{plus}</span> <span className="text-destructive">−{minus}</span>
  </span>
)

/** A step's why: its body as written, else the headline and parts of the changelog section it adds, else that it has none. */
function Why({ step }: { step: Step }) {
  if (step.body) return <p className="mt-1 max-h-40 overflow-y-auto text-meta leading-4 whitespace-pre-wrap text-muted-foreground">{unwrapped(step.body)}</p>
  if (!step.noted) return <p className="mt-1 text-meta text-muted-foreground/60 italic">no why written</p>

  return (
    <div className="mt-1 text-meta leading-4 text-muted-foreground">
      <p className="max-h-24 overflow-y-auto">
        {step.noted.breaking && <span className="mr-1 rounded-[3px] bg-destructive/15 px-1 font-semibold text-destructive">Breaking</span>}
        <span className="text-foreground/80">{step.noted.headline}</span>
      </p>
      {step.noted.parts.length > 0 && (
        <ul className="mt-0.5">
          {step.noted.parts.map((part) => (
            <li key={part} className="truncate">
              · {part}
            </li>
          ))}
        </ul>
      )}
      <p className="font-mono text-badge text-muted-foreground/60">from CHANGELOG.md, {step.noted.version}</p>
    </div>
  )
}

/** The story, from far: each step its title, up to two lines, its age and lines; the picked one shows its why. */
function StoryList({ story, step, onStep }: { story: Story; step: string; onStep: (id: string) => void }) {
  const now = useNow(60_000)

  return (
    <div className="flex flex-col py-1">
      {story.steps.map((one) => {
        const picked = one.id === step

        return (
          <div key={one.id} className={cn(picked && "bg-foreground/[0.06]")}>
            <button
              type="button"
              aria-current={picked ? "true" : undefined}
              title={`${one.kind === "commit" ? `${one.id} · ` : ""}${one.summary}\n${one.files} files · +${one.plus} −${one.minus}`}
              onClick={() => onStep(one.id)}
              className="flex w-full items-start gap-2 px-3 py-[3px] text-left text-body leading-4 hover:bg-foreground/[0.05]"
            >
              <span className={cn("mt-[5px] size-1.5 shrink-0 rounded-full", one.kind === "commit" ? "bg-foreground/40" : one.kind === "wip" ? "bg-warning" : "bg-primary")} />
              <span className={cn("line-clamp-2 min-w-0 flex-1", picked ? "text-foreground" : one.kind === "commit" ? "text-foreground/80" : "text-muted-foreground")}>{one.summary}</span>
              {one.kind === "commit" && <span className="shrink-0 font-mono text-badge text-muted-foreground/70">{ago(one.t, now)}</span>}
              <Counts plus={one.plus} minus={one.minus} />
            </button>
            {picked && (
              <div className="px-3 pb-1.5 pl-[1.6rem]">
                {one.kind === "commit" && (
                  <div className="font-mono text-badge text-muted-foreground/70">
                    {one.id} · {new Date(one.t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {one.files} files
                  </div>
                )}
                {(one.kind !== "all" || one.noted) && <Why step={one} />}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** A step's files as a dense tree: status, name, lines, heat. A directory folds on a click. */
function FileTree({ tree, heat, file, onFile }: { tree: Tree[]; heat: Map<string, number>; file: string; onFile: (path: string) => void }) {
  const [shut, setShut] = useState<Set<string>>(new Set())
  const rows: ReactNode[] = []
  const walk = (nodes: Tree[], depth: number) => {
    for (const node of nodes) {
      const indent = { paddingLeft: `${0.5 + depth * 0.7}rem` }

      if (node.file) {
        const status = STATUS[node.file.moved ? "renamed" : node.file.status]

        rows.push(
          <button
            key={node.path}
            type="button"
            data-file={node.path}
            aria-current={node.path === file ? "true" : undefined}
            title={`${node.file.from ? `${node.file.from} → ` : ""}${node.path}`}
            onClick={() => onFile(node.path)}
            className={cn("flex h-5 w-full items-center gap-1.5 pr-3 text-left font-mono text-meta", node.path === file ? "bg-foreground/10 text-foreground" : "text-foreground/80 hover:bg-foreground/[0.05]")}
            style={indent}
          >
            <span className={cn("w-2 shrink-0 text-badge font-semibold", status.tone)}>{status.letter}</span>
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <Counts plus={node.file.plus} minus={node.file.minus} />
            <span className={cn("h-2.5 w-1 shrink-0 rounded-[1px]", HEAT[heat.get(node.path) ?? 2])} />
          </button>
        )
        continue
      }

      const open = !shut.has(node.path)

      rows.push(
        <button
          key={`${node.path}/`}
          type="button"
          onClick={() => setShut((was) => (was.delete(node.path) ? new Set(was) : new Set(was).add(node.path)))}
          className="flex h-5 w-full items-center gap-1 pr-3 text-left font-mono text-meta text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground"
          style={indent}
        >
          <Chevron open={open} className="size-3 text-current" />
          <span className="min-w-0 flex-1 truncate">{node.name}/</span>
          {!open && <Counts plus={node.plus} minus={node.minus} className="opacity-70" />}
        </button>
      )
      if (open) walk(node.children, depth + 1)
    }
  }

  walk(tree, 0)

  return <div className="flex flex-col py-1">{rows}</div>
}

/** The first row whose span reaches past `y`, by halving: `tops` holds each row's top, then the total height. */
const rowAt = (tops: number[], y: number) => {
  let lo = 0
  let hi = tops.length - 2

  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1

    if (tops[mid]! <= y) lo = mid
    else hi = mid - 1
  }

  return Math.max(0, lo)
}

/**
 * One file's diff, whole, drawn only where it is on screen. A long line wraps under its own text, so a row is as tall
 * as its text; the text column is a whole number of characters wide, so a row's height is known from its length. A
 * hunk's head opens to the lines it skipped; `jump` moves to the next or previous hunk. Asked for at a `line`, it opens
 * there: the hunk that skips it opens, the line comes to the middle of the screen, once, and stays marked.
 */
function DiffView({ map, step, path, line, jump, label }: { map: string; step: string; path: string; line: number; jump: { current?: (by: 1 | -1) => void }; label: ReactNode }) {
  const { view: diff } = useLive<Diff>(`/~diff/${map}/${step}/${path}`)
  const box = useRef<HTMLDivElement>(null)
  const probe = useRef<HTMLSpanElement>(null)
  const [top, setTop] = useState(0)
  const [size, setSize] = useState({ width: 1000, height: 800, ch: 7.2 })
  const [opened, setOpened] = useState<Set<number>>(new Set())
  const landed = useRef("")
  const current = diff?.path === path && diff.step === step
  const lines = diff?.lines ?? []
  const coloured = useMemo(() => {
    const language = languageOf(diff?.path ?? "")

    return { before: highlightLines(diff?.before ?? "", language), after: highlightLines(diff?.after ?? "", language) }
  }, [diff])
  const texts = useMemo(() => ({ before: (diff?.before ?? "").split("\n"), after: (diff?.after ?? "").split("\n") }), [diff])
  const rows = useMemo(() => rowsOf(lines, texts, opened), [lines, texts, opened])
  const width = String(lines.reduce((most, line) => Math.max(most, line.a, line.b), 1)).length
  // The gutter is both numbers and a gap, the sign two characters, one more at the right edge; the text takes the rest, whole characters.
  const gutter = width * 2 + 3
  const cols = Math.max(20, Math.floor(size.width / size.ch) - gutter - 2 - 1)
  const tops = useMemo(() => {
    const out = [0]

    for (const row of rows) out.push(out.at(-1)! + (row.k === "@" ? 1 : wrapped(row.t, cols)) * ROW)

    return out
  }, [rows, cols])
  const starts = useMemo(() => rows.flatMap((row, i) => (row.hunk !== undefined ? [i] : [])), [rows])
  // A file all added or all removed is told by its gutter's sign: colour is kept for what changed inside a file.
  const tinted = diff?.status === "modified" || diff?.status === "renamed"

  useLayoutEffect(() => {
    const el = box.current

    if (!el) return

    const seen = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight, ch: (probe.current?.getBoundingClientRect().width ?? 720) / 100 || 7.2 }))

    seen.observe(el)

    return () => seen.disconnect()
  }, [])
  useEffect(() => {
    box.current?.scrollTo({ top: 0 })
    setTop(0)
    setOpened(new Set())
    landed.current = ""
  }, [map, step, path])
  jump.current = (by) => {
    const el = box.current

    if (!el) return

    const at = rowAt(tops, el.scrollTop + 1)
    const to = by > 0 ? starts.find((i) => i > at) : [...starts].reverse().find((i) => i < at)

    if (to !== undefined) el.scrollTo({ top: tops[to] })
  }

  const from = rowAt(tops, top - OVER * ROW)
  const to = Math.min(rows.length, rowAt(tops, top + size.height + OVER * ROW) + 1)
  const html = (row: Row) => marked((row.k === "-" ? coloured.before[row.a - 1] : coloured.after[row.b - 1]) ?? escaped(row.t), row.marks ?? [])
  const open = (hunk: number) => setOpened((was) => new Set(was).add(hunk))
  // The line asked for is a row once its diff is in; where a hunk's head skips it, that hunk opens first.
  const target = line ? rows.findIndex((row) => row.k !== "-" && row.k !== "@" && row.b === line) : -1
  const skipping = line && target < 0 ? rows.find((row) => row.k === "@" && row.skips && line >= row.b - row.skips && line < row.b) : undefined
  const missed = !!line && current && target < 0 && !skipping

  useEffect(() => {
    const el = box.current
    const key = `${map}/${step}/${path}:${line}`

    if (!current || !line || !el || landed.current === key) return
    if (skipping?.hunk !== undefined && !opened.has(skipping.hunk)) return void setOpened((was) => new Set(was).add(skipping.hunk!))
    landed.current = key
    if (target >= 0) el.scrollTo({ top: Math.max(0, tops[target]! - el.clientHeight / 2 + ROW / 2) })
  }, [current, line, map, step, path, target, skipping, opened, tops])

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-7 shrink-0 items-center gap-3 border-b border-border/60 px-3 text-body">
        {label}
        {missed && <span className="shrink-0 text-meta text-warning">line {line} is not in this diff</span>}
      </div>
      <div ref={box} onScroll={(event) => setTop(event.currentTarget.scrollTop)} className={cn("relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto", !current && "opacity-60")}>
        <span ref={probe} aria-hidden className="invisible absolute font-mono text-body whitespace-pre">
          {"0".repeat(100)}
        </span>
        {current && lines.length === 0 && <p className="p-3 text-meta text-muted-foreground">No text change to show: a binary file, or a change of mode alone.</p>}
        <div className="map-diff font-mono text-body" style={{ paddingTop: tops[from], paddingBottom: tops.at(-1)! - tops[to]!, lineHeight: `${ROW}px` }}>
          {rows.slice(from, to).map((row, i) =>
            row.k === "@" ? (
              <button
                key={`@${row.hunk}`}
                type="button"
                disabled={!row.skips}
                title={row.skips ? `show the ${row.skips} lines this hunk skips` : undefined}
                onClick={() => open(row.hunk!)}
                className={cn("flex w-full bg-info/10 text-left text-muted-foreground", row.skips && "cursor-pointer hover:bg-info/20")}
                style={{ height: ROW }}
              >
                <span className="shrink-0 px-2 text-right" style={{ width: `${gutter}ch` }}>
                  {row.skips ? `⋯ ${row.skips}` : "⋯"}
                </span>
                <span className="min-w-0 flex-1 truncate pr-4 pl-[2ch] whitespace-pre">
                  @@ −{row.a} +{row.b} @@ {row.t}
                </span>
              </button>
            ) : (
              <div key={from + i} data-k={row.k} className={cn("flex", tinted && row.k === "+" && "bg-success/10", tinted && row.k === "-" && "bg-destructive/10", row.hunk !== undefined && "border-t border-info/30", row.k !== "-" && line > 0 && row.b === line && "map-at")}>
                <span className="relative flex shrink-0 justify-end gap-[1ch] text-right text-muted-foreground/60 select-none" style={{ width: `${gutter}ch`, paddingRight: "1ch" }}>
                  <span style={{ width: `${width}ch` }}>{row.a || ""}</span>
                  <span style={{ width: `${width}ch` }}>{row.b || ""}</span>
                </span>
                <span className={cn("w-[2ch] shrink-0 text-center select-none", row.k === "+" ? "text-success" : row.k === "-" ? "text-destructive" : "text-transparent")}>{row.k}</span>
                <span className="break-all whitespace-pre-wrap text-foreground/90" style={{ width: `${cols}ch`, tabSize: 2 }} dangerouslySetInnerHTML={{ __html: html(row) }} />
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

function StoryPage({ maps, map, path }: { maps: Brief[]; map: string; path: string }) {
  const { navigate, address } = useTab()
  const { view: story } = useLive<Story>(`/~story/${map}`)
  const [picked, setPicked] = useState<Record<string, string>>({})
  const steps = story?.name === map ? story.steps : []
  // A finding's link names a line of the whole change, the step its findings are pinned on.
  const asked = atLine(path)
  const step = asked.line ? "all" : (steps.find((one) => one.id === picked[map])?.id ?? steps[0]?.id ?? "all")
  const { view: listed } = useLive<{ step: string; files: File[] }>(`/~files/${map}/${step}`)
  const files = useMemo(() => (listed?.step === step ? listed.files : []), [listed, step])
  const tree = useMemo(() => treeOf(files), [files])
  const paths = useMemo(() => order(tree), [tree])
  const heat = useMemo(() => heats(files), [files])
  const shown = steps.find((one) => one.id === step)
  // With no file asked for, the whole change and what is not committed open at the first file to read first; a commit
  // opens at its hottest, where most of its lines changed.
  const opening = shown?.kind === "commit" ? undefined : story?.first.find((one) => paths.includes(one))
  const file = paths.includes(path) ? path : paths.includes(asked.path) ? asked.path : (opening ?? [...heat].find(([, step]) => step === 0)?.[0] ?? paths[0] ?? "")
  const line = file === asked.path ? asked.line : 0
  const jump = useRef<(by: 1 | -1) => void>(undefined)
  // From an open file, `[ ]` keep it: the steps that touch it, under the name it has in each.
  const { view: follow } = useLive<{ path: string; steps: { step: string; path: string }[] }>(path && file ? `/~follow/${map}/${file}` : `/~story/${map}`)
  const [said, setSaid] = useState("")
  const meta = files.find((one) => one.path === file)
  const go = (to: string) => navigate(`/maps/${map}${to ? `/${to}` : ""}`)
  // Another step leaves the line a finding's link named: the file stays, at no line.
  const pick = (id: string, to = file) => {
    setSaid("")
    setPicked((was) => ({ ...was, [map]: id }))
    if (line || to !== file) go(to)
  }
  const keys = useRef<(event: KeyboardEvent) => void>(undefined)

  keys.current = (event) => {
    const by = event.key === "j" || event.key === "]" || event.key === "n" ? 1 : -1
    const at = steps.findIndex((one) => one.id === step)
    const touching = path && follow?.path === file ? follow.steps : undefined

    setSaid("")

    if (event.key === "j" || event.key === "k") go(paths[Math.min(paths.length - 1, Math.max(0, paths.indexOf(file) + by))] ?? "")
    else if (event.key === "n" || event.key === "p") jump.current?.(by)
    else if ((event.key === "[" || event.key === "]") && touching) {
      const order = (id: string) => steps.findIndex((one) => one.id === id)
      const next = by > 0 ? touching.find((one) => order(one.step) > at) : touching.findLast((one) => order(one.step) < at)

      if (!next) setSaid(by > 0 ? "no later step touches this file" : "no earlier step touches this file")
      else {
        pick(next.step, next.path)
      }
    } else if (event.key === "[" || event.key === "]") {
      const next = steps[Math.min(steps.length - 1, Math.max(0, at + by))]

      if (next) pick(next.id)
    } else return
    event.preventDefault()
  }
  useEffect(() => {
    const on = (event: KeyboardEvent) => {
      // A key typed into a field is the field's; one sent to the window or the page is the page's.
      const target = event.target instanceof Element ? event.target : null

      if (event.metaKey || event.ctrlKey || event.altKey || target?.closest("input, textarea, [contenteditable]")) return
      keys.current?.(event)
    }

    window.addEventListener("keydown", on)

    return () => window.removeEventListener("keydown", on)
  }, [])
  // The file in view keeps its row in sight as the keys move through the tree.
  useEffect(() => {
    document.querySelector(`[data-file="${CSS.escape(file)}"]`)?.scrollIntoView({ block: "nearest" })
  }, [file])

  if (!story) return <Content.Empty>Reading the change.</Content.Empty>

  return (
    <Frame.Split
      id="explorer-map"
      sidebarLabel="Story"
      sidebarTitle="Story"
      sidebar={
        <div className="flex h-full min-h-0 flex-col">
          <div className="max-h-[45%] shrink-0 overflow-y-auto">
            <StoryList story={story} step={step} onStep={pick} />
          </div>
          {/* The files of the step under a heading of their own, so the two lists never read as one. */}
          <div className="flex h-7 shrink-0 items-center gap-1.5 border-y border-border/70 px-3 text-meta font-medium text-muted-foreground">
            Files
            {files.length > 0 && <span className="font-normal text-muted-foreground/60 tabular-nums">{files.length}</span>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {files.length ? <FileTree key={`${map}/${step}`} tree={tree} heat={heat} file={file} onFile={go} /> : <p className="p-3 text-meta text-muted-foreground">{listed?.step === step ? "No files changed." : "Reading."}</p>}
          </div>
          <div className="shrink-0 border-t border-border/60 px-3 py-1 font-mono text-badge text-muted-foreground/70">j k file · n p hunk · [ ] step</div>
        </div>
      }
      headerNav={
        <>
          <Header.Crumb label="Explorer" onClick={() => navigate("/")} />
          {maps.length > 1 ? (
            <Header.Segments label="Map" options={maps.map((one) => ({ id: one.name, label: one.name }))} value={map} set={(name) => navigate(`/maps/${name}`)} />
          ) : (
            <Header.Title>{map}</Header.Title>
          )}
          <span className="truncate text-meta text-muted-foreground">
            from <span className="font-mono text-foreground/80">{story.base}</span> · {story.said}
          </span>
        </>
      }
      headerTools={<Header.Copy uri={`${address}/maps/${map}${file ? `/${file}${line ? `:${line}` : ""}` : ""}`} />}
    >
      {file && shown ? (
        <DiffView
          map={map}
          step={step}
          path={file}
          line={line}
          jump={jump}
          label={
            <>
              <span className="min-w-0 truncate font-mono text-foreground">
                <span className="text-muted-foreground">{file.split("/").slice(0, -1).join("/")}/</span>
                {file.split("/").pop()}
              </span>
              {meta && (
                <span className={cn("shrink-0 text-meta", STATUS[meta.moved ? "renamed" : meta.status].tone)}>
                  {meta.from ? `renamed from ${meta.from}` : meta.moved ? `moved from ${meta.moved}` : meta.status}
                </span>
              )}
              {meta && <Counts plus={meta.plus} minus={meta.minus} className="text-meta" />}
              {said && <span className="shrink-0 text-meta text-warning">{said}</span>}
              <span className="ml-auto min-w-0 truncate text-meta text-muted-foreground">{shown.kind === "commit" ? `${shown.id} ${shown.summary}` : shown.summary}</span>
              <span className="shrink-0 font-mono text-meta text-muted-foreground/70 tabular-nums">
                {paths.indexOf(file) + 1}/{paths.length}
              </span>
            </>
          }
        />
      ) : (
        <Content.Empty>{listed?.step === step ? "Nothing changed in this step." : "Reading the change."}</Content.Empty>
      )}
    </Frame.Split>
  )
}

/** A map's page, at `/maps/NAME/PATH`: a map not standing (one a link names) is read from that base, once. */
export function MapPage({ parts }: { parts: string[] }) {
  const { call } = useTab()
  const { view } = useLive<{ maps: Brief[] }>("/maps")
  const maps = (view?.maps ?? []).filter((it) => it.standing === "read")
  const map = parts[0] ?? maps[0]?.name ?? ""
  const asked = useRef("")
  const missing = !!map && !!view && !view.maps.some((it) => it.name === map)

  useEffect(() => {
    if (!missing || asked.current === map) return
    asked.current = map
    void call("/", "map", { base: map }, { quiet: true })
  }, [missing, map, call])

  if (!map || !maps.some((it) => it.name === map)) {
    const reading = (missing && asked.current !== map) || view?.maps.some((it) => it.standing === "reading")

    return <Content.Empty>{reading ? "Reading the change." : missing ? `Git knows no base ${map}.` : "No map stands yet."}</Content.Empty>
  }

  return <StoryPage maps={maps} map={map} path={parts.slice(1).join("/")} />
}
