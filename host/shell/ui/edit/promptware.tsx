// Edit Mode's Promptware view: renders a skill's SKILL.md and references/*.md through a deterministic Salience GFM
// lens (framings, situational moments, attend/mute cues, leaps, taste pairs, diagnostics, and grounded source view),
// falling back to a clean Markdown reader when the skill has no Salience GFM primitives.
import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "../../../../ui/kit/cn.ts"
import { Content } from "../../../../ui/kit/layouts/content.tsx"
import { usePref } from "../../../../ui/kit/prefs.ts"
import type { PromptFile } from "../../src/promptware.ts"
import {
  analyzePromptware,
  byOperator,
  SALIENT_LINE_KINDS,
  scopeOf,
  situationsOf,
  splitLines,
  UNSCOPED,
  type AnalyzedPromptware,
  type Diagnostic,
  type FramingScope,
  type LineKind,
  type Primitive,
} from "./salience-view.ts"

type Loaded = { files: PromptFile[] } | { error: string }
type Axis = "moments" | "operators"
type Pane =
  | { kind: "framing"; id: string }
  | { kind: "diagnostics" }
  | { kind: "source"; file: string; line?: number }

/** Splits a leading YAML frontmatter block from the body, so its keys show as facts above the text. */
export function fronted(text: string): { facts: [string, string][]; body: string } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(text)

  if (!match) return { facts: [], body: text }

  const facts = match[1]!.split("\n").flatMap((line): [string, string][] => {
    const colon = line.indexOf(":")

    return colon > 0 ? [[line.slice(0, colon).trim(), line.slice(colon + 1).trim().replace(/^(["'])(.*)\1$/, "$2")]] : []
  })

  return { facts, body: text.slice(match[0].length) }
}

const sourceLabel = (file: string, line?: number) => (line !== undefined ? `${file}:${line}` : file)

function SourceLink({ file, line, onJump }: { file?: string; line?: number; onJump: (file: string, line?: number) => void }) {
  if (!file) return null

  return (
    <button
      type="button"
      onClick={() => onJump(file, line)}
      className="shrink-0 cursor-pointer font-mono text-badge text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      {sourceLabel(file, line)}
    </button>
  )
}

function PrimitiveRow({ primitive, onJump }: { primitive: Primitive; onJump: (file: string, line?: number) => void }) {
  if (primitive.section === "cue") {
    const { item } = primitive
    const isAttend = item.kind === "attend"

    return (
      <div data-primitive={item.kind} className="flex flex-col gap-1 border-t border-border/50 py-2.5 first:border-t-0">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className={cn("shrink-0 font-mono text-badge font-medium uppercase", isAttend ? "text-success" : "text-destructive")}>{item.kind}</span>
            <span className="text-body font-medium text-foreground">{item.signal}</span>
          </div>
          <SourceLink file={item.source?.file} line={item.source?.line} onJump={onJump} />
        </div>
        {item.why && <p className="pl-12 text-meta text-muted-foreground">{item.why}</p>}
      </div>
    )
  }

  if (primitive.section === "leap") {
    const { item } = primitive

    return (
      <div data-primitive="leap" className="flex flex-col gap-1 border-t border-border/50 py-2.5 first:border-t-0">
        <div className="flex items-baseline justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="shrink-0 font-mono text-badge font-medium text-warning uppercase">leap</span>
            <span className="text-body font-medium text-foreground">{item.leap}</span>
          </div>
          <SourceLink file={item.source?.file} line={item.source?.line} onJump={onJump} />
        </div>
        <div className="flex flex-col gap-0.5 pl-12 text-meta">
          <p className="text-muted-foreground">
            <span className="line-through opacity-80">{item.naive}</span>
            <span className="mx-1.5 text-muted-foreground/60">→</span>
            <span className="text-foreground/90">{item.leap}</span>
          </p>
          {item.consequence && <p className="text-muted-foreground">{item.consequence}</p>}
        </div>
      </div>
    )
  }

  const { item } = primitive

  return (
    <div data-primitive="taste" className="flex flex-col gap-1.5 border-t border-border/50 py-2.5 first:border-t-0">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-mono text-badge font-medium text-primary uppercase">taste</span>
          <span className="text-body font-medium text-foreground">
            {item.winner} <span className="text-muted-foreground">&gt;</span> {item.loser}
          </span>
        </div>
        <SourceLink file={item.source?.file} line={item.source?.line} onJump={onJump} />
      </div>
      {(item.reject || item.prefer) && (
        <div className="flex flex-col gap-1 pl-12 text-meta">
          {item.reject && (
            <p className="text-muted-foreground">
              <span className="mr-1.5 font-mono text-badge text-destructive uppercase">reject</span>
              {item.reject}
            </p>
          )}
          {item.prefer && (
            <p className="text-muted-foreground">
              <span className="mr-1.5 font-mono text-badge text-success uppercase">prefer</span>
              {item.prefer}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function FramingLens({
  analyzed,
  scope,
  axis,
  onAxis,
  onJump,
}: {
  analyzed: AnalyzedPromptware
  scope: FramingScope
  axis: Axis
  onAxis: (next: Axis) => void
  onJump: (file: string, line?: number) => void
}) {
  const framing = scope.framing
  const metrics = framing?.metrics ?? analyzed.unscoped
  const groups = useMemo(() => situationsOf(scope), [scope])
  const operators = useMemo(() => byOperator(scope.cues, scope.leaps, scope.taste), [scope])
  const isStanding = framing && framing.id === analyzed.framings[0]?.id

  return (
    <div data-slot="promptware-lens" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-6 py-5">
      <header className="flex flex-col gap-2 border-b border-border/70 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-badge tracking-wide text-muted-foreground uppercase">{framing ? framing.gate : "unscoped"}</span>
            {metrics && (
              <span className={cn("font-mono text-badge tabular-nums", metrics.overloaded ? "text-warning" : "text-muted-foreground")}>
                {metrics.contrast}% contrast · {metrics.windowLines}L window
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <SourceLink file={framing?.source?.file} line={framing?.source?.line} onJump={onJump} />
            {operators.length > 0 && (
              <div role="group" aria-label="Group primitives by" className="inline-flex rounded border border-border/70 p-0.5 text-badge">
                {(["moments", "operators"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={axis === mode}
                    onClick={() => onAxis(mode)}
                    className={cn(
                      "cursor-pointer rounded-sm px-2 py-0.5 capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      axis === mode ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <h2 className="text-title font-semibold tracking-tight text-foreground">{framing ? framing.name : "Unscoped primitives"}</h2>
        {framing && framing.gate !== "always" && framing.when && (
          <p className="text-meta text-muted-foreground">
            <span className="mr-1.5 font-mono text-badge uppercase">when</span>
            {framing.when}
          </p>
        )}
        {framing?.stance && <p className="text-body leading-relaxed text-foreground/90">{framing.stance}</p>}
        {isStanding && analyzed.boundary && (
          <p className="text-meta text-muted-foreground">
            <span className="mr-1.5 font-mono text-badge uppercase">boundary</span>
            {analyzed.boundary}
          </p>
        )}
      </header>

      <div className="flex flex-col gap-5 pt-4">
        {operators.length === 0 ? (
          <p className="text-meta text-muted-foreground">No salience primitives are scoped directly to this framing.</p>
        ) : axis === "moments" ? (
          groups.map((group) => (
            <section key={group.id} data-moment={group.when || "standing"} className="flex flex-col">
              {group.when ? (
                <div className="mb-1 flex items-baseline justify-between gap-3 pb-1">
                  <h3 className="text-section font-medium text-foreground">{group.when}</h3>
                  <SourceLink file={group.source?.file} line={group.source?.line} onJump={onJump} />
                </div>
              ) : groups.length > 1 ? (
                <h3 className="mb-1 pb-1 font-mono text-badge tracking-wide text-muted-foreground uppercase">Standing</h3>
              ) : null}
              <div className="flex flex-col">
                {group.primitives.map((primitive) => (
                  <PrimitiveRow key={`${primitive.section}:${primitive.item.id}`} primitive={primitive} onJump={onJump} />
                ))}
              </div>
            </section>
          ))
        ) : (
          <div className="flex flex-col">
            {operators.map((primitive) => (
              <PrimitiveRow key={`${primitive.section}:${primitive.item.id}`} primitive={primitive} onJump={onJump} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function DiagnosticsView({ diagnostics, onJump }: { diagnostics: Diagnostic[]; onJump: (file: string, line?: number) => void }) {
  return (
    <div data-slot="promptware-diagnostics" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-6 py-5">
      <header className="flex flex-col gap-1 border-b border-border/70 pb-4">
        <span className="font-mono text-badge tracking-wide text-muted-foreground uppercase">Diagnostics</span>
        <h2 className="text-title font-semibold tracking-tight text-foreground">
          {diagnostics.length} {diagnostics.length === 1 ? "finding" : "findings"}
        </h2>
      </header>
      <div className="flex flex-col pt-2">
        {diagnostics.map((item, idx) => (
          <div key={`${item.code}-${item.file ?? ""}-${item.line ?? idx}`} className="flex flex-col gap-1 border-b border-border/50 py-3 last:border-b-0">
            <div className="flex items-baseline justify-between gap-3">
              <div className="flex min-w-0 items-baseline gap-2">
                <span
                  className={cn(
                    "shrink-0 font-mono text-badge font-medium uppercase",
                    item.severity === "warn" ? "text-warning" : "text-muted-foreground"
                  )}
                >
                  {item.code}
                </span>
                <span className="text-body font-medium text-foreground">{item.summary}</span>
              </div>
              <SourceLink file={item.file} line={item.line} onJump={onJump} />
            </div>
            <p className="text-meta text-muted-foreground">{item.detail}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

const lineTone = (kind: LineKind | undefined): string => {
  if (!kind || kind === "empty") return "text-muted-foreground/50"
  if (SALIENT_LINE_KINDS.has(kind)) return "text-foreground"
  if (kind === "heading") return "font-medium text-foreground/90"
  if (kind === "meta") return "text-muted-foreground/60"

  return "text-muted-foreground/70"
}

function SourceView({ file, analyzed, targetLine }: { file: PromptFile; analyzed: AnalyzedPromptware; targetLine?: number }) {
  const lines = useMemo(() => splitLines(file.text), [file.text])
  const kinds = analyzed.fileKinds[file.path] ?? []
  const unmapped = analyzed.unmappedLines[file.path]
  const dead = analyzed.deadHeadingLines[file.path]
  const targetRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (targetLine !== undefined) targetRef.current?.scrollIntoView({ block: "center" })
  }, [file.path, targetLine])

  return (
    <div data-slot="promptware-source" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 items-baseline justify-between gap-3 border-b border-border/70 px-5 py-3">
        <span className="truncate font-mono text-body font-medium text-foreground">{file.path}</span>
        <span className="shrink-0 font-mono text-badge text-muted-foreground tabular-nums">{file.lines} lines</span>
      </header>
      <div className="min-h-0 flex-1 overflow-auto py-3 font-mono text-meta leading-relaxed">
        {lines.map((text, index) => {
          const lineNo = index + 1
          const kind = kinds[index]
          const isTarget = targetLine === lineNo
          const tag = dead?.has(lineNo) ? "dead heading" : unmapped?.has(lineNo) ? "unmapped" : undefined

          return (
            <div
              key={lineNo}
              ref={isTarget ? targetRef : undefined}
              data-line={lineNo}
              data-kind={kind ?? "mechanics"}
              className={cn("flex items-baseline gap-3 px-4 py-0.5", isTarget && "bg-warning/10")}
            >
              <span className="w-8 shrink-0 text-right text-badge text-muted-foreground/50 tabular-nums select-none">{lineNo}</span>
              <span className={cn("min-w-0 flex-1 whitespace-pre-wrap break-words", lineTone(kind))}>{text || " "}</span>
              {tag && <span className="shrink-0 text-badge text-warning">{tag}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function PlainPromptware({ files }: { files: PromptFile[] }) {
  const [chosen, setChosen] = useState("SKILL.md")
  const file = files.find((f) => f.path === chosen) ?? files[0]!
  const { facts, body } = fronted(file.text)
  const total = files.reduce((sum, f) => sum + f.lines, 0)

  return (
    <div data-slot="promptware" className="flex min-h-0 min-w-0 flex-1">
      <nav aria-label="Skill files" className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border/70 p-1.5">
        {files.map((f) => (
          <button
            key={f.path}
            type="button"
            aria-current={f === file ? "page" : undefined}
            onClick={() => setChosen(f.path)}
            className={cn(
              "flex cursor-pointer items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-meta outline-none",
              "focus-visible:ring-2 focus-visible:ring-ring/60",
              f === file ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
            )}
          >
            <span className="truncate font-mono">{f.path}</span>
            <span className="shrink-0 tabular-nums">{f.lines}</span>
          </button>
        ))}
        <div className="mt-auto px-2 pt-2 text-badge text-muted-foreground tabular-nums">{total} lines in all</div>
      </nav>
      <Content.Prose title={file.path} meta={<span className="tabular-nums">{file.lines} lines</span>}>
        {facts.length > 0 && (
          <dl className="flex flex-col gap-1 rounded-md border border-border/70 bg-muted/40 p-2.5 text-meta">
            {facts.map(([key, value]) => (
              <div key={key} className="flex gap-2">
                <dt className="shrink-0 font-mono text-muted-foreground">{key}</dt>
                <dd className="min-w-0">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <Content.Markdown text={body} />
      </Content.Prose>
    </div>
  )
}

/** Pure presentational Promptware view over loaded `PromptFile[]`, switching between Salience Lens and Markdown fallback. */
export function PromptwareView({ surface, files }: { surface: string; files: PromptFile[] }) {
  const analyzed = useMemo(() => analyzePromptware(surface, files), [surface, files])
  const [axis, setAxis] = usePref<Axis>("tribe.promptwareAxis", "moments")
  const defaultPane = (): Pane => {
    if (analyzed.framings[0]) return { kind: "framing", id: analyzed.framings[0].id }
    if (analyzed.unscoped) return { kind: "framing", id: UNSCOPED }

    return { kind: "source", file: files[0]?.path ?? "SKILL.md" }
  }
  const [pane, setPane] = useState<Pane>(defaultPane)

  useEffect(() => {
    setPane(defaultPane())
  }, [surface])

  if (!files.length) return <Content.Empty>This surface's skill has no SKILL.md or references.</Content.Empty>
  if (!analyzed.mapped) return <PlainPromptware files={files} />

  const total = files.reduce((sum, f) => sum + f.lines, 0)
  const jump = (file: string, line?: number) => {
    if (files.some((f) => f.path === file)) setPane({ kind: "source", file, ...(line !== undefined && { line }) })
  }
  const activeScope = pane.kind === "framing" ? (scopeOf(analyzed, pane.id) ?? scopeOf(analyzed, analyzed.framings[0]?.id ?? UNSCOPED)) : undefined
  const activeFile = pane.kind === "source" ? (files.find((f) => f.path === pane.file) ?? files[0]!) : undefined

  return (
    <div data-slot="promptware" data-mapped="true" className="flex min-h-0 min-w-0 flex-1">
      <nav aria-label="Salience lens and skill files" className="flex w-56 shrink-0 flex-col gap-3 overflow-y-auto border-r border-border/70 p-2">
        <div className="flex flex-col gap-0.5">
          <div className="px-2 pb-1 font-mono text-badge tracking-wide text-muted-foreground/70 uppercase">Lens</div>
          {analyzed.framings.map((f) => {
            const selected = pane.kind === "framing" && pane.id === f.id
            const warned = Boolean(f.metrics?.overloaded || (f.gate === "always" && analyzed.collidingAlways))

            return (
              <button
                key={f.id}
                type="button"
                aria-current={selected ? "page" : undefined}
                onClick={() => setPane({ kind: "framing", id: f.id })}
                className={cn(
                  "flex cursor-pointer flex-col gap-0.5 rounded px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  selected ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-meta font-medium">{f.name}</span>
                  {warned && <span aria-label="Warning" className="size-1.5 shrink-0 rounded-full bg-warning" />}
                </div>
                <div className="flex items-baseline justify-between gap-2 font-mono text-badge text-muted-foreground/80">
                  <span>{f.gate}</span>
                  {f.metrics && <span className="tabular-nums">{f.metrics.contrast}%</span>}
                </div>
              </button>
            )
          })}
          {analyzed.unscoped && (
            <button
              type="button"
              aria-current={pane.kind === "framing" && pane.id === UNSCOPED ? "page" : undefined}
              onClick={() => setPane({ kind: "framing", id: UNSCOPED })}
              className={cn(
                "flex cursor-pointer items-baseline justify-between gap-2 rounded px-2 py-1.5 text-left text-meta outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                pane.kind === "framing" && pane.id === UNSCOPED ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              )}
            >
              <span className="truncate">Unscoped</span>
              <span className="shrink-0 font-mono text-badge tabular-nums">{analyzed.unscoped.contrast}%</span>
            </button>
          )}
          {analyzed.diagnostics.length > 0 && (
            <button
              type="button"
              aria-current={pane.kind === "diagnostics" ? "page" : undefined}
              onClick={() => setPane({ kind: "diagnostics" })}
              className={cn(
                "mt-1 flex cursor-pointer items-baseline justify-between gap-2 rounded px-2 py-1.5 text-left text-meta outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                pane.kind === "diagnostics" ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
              )}
            >
              <span>Diagnostics</span>
              <span
                className={cn(
                  "shrink-0 font-mono text-badge tabular-nums",
                  analyzed.diagnostics.some((d) => d.severity === "warn") ? "text-warning" : "text-muted-foreground"
                )}
              >
                {analyzed.diagnostics.length}
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-col gap-0.5 border-t border-border/50 pt-3">
          <div className="px-2 pb-1 font-mono text-badge tracking-wide text-muted-foreground/70 uppercase">Files</div>
          {files.map((f) => {
            const selected = pane.kind === "source" && pane.file === f.path

            return (
              <button
                key={f.path}
                type="button"
                aria-current={selected ? "page" : undefined}
                onClick={() => setPane({ kind: "source", file: f.path })}
                className={cn(
                  "flex cursor-pointer items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-meta outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                  selected ? "bg-foreground/10 text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                )}
              >
                <span className="truncate font-mono">{f.path}</span>
                <span className="shrink-0 tabular-nums">{f.lines}</span>
              </button>
            )
          })}
        </div>

        <div className="mt-auto px-2 pt-2 text-badge text-muted-foreground tabular-nums">{total} lines in all</div>
      </nav>

      {pane.kind === "diagnostics" ? (
        <DiagnosticsView diagnostics={analyzed.diagnostics} onJump={jump} />
      ) : pane.kind === "source" && activeFile ? (
        <SourceView file={activeFile} analyzed={analyzed} targetLine={pane.line} />
      ) : activeScope ? (
        <FramingLens analyzed={analyzed} scope={activeScope} axis={axis} onAxis={setAxis} onJump={jump} />
      ) : null}
    </div>
  )
}

export function Promptware({ surface }: { surface: string }) {
  const [loaded, setLoaded] = useState<Loaded>()

  useEffect(() => {
    let live = true

    setLoaded(undefined)
    void fetch(`/_/skill/${encodeURIComponent(surface)}`, { headers: { accept: "application/json" } })
      .then(async (res) => (await res.json()) as Loaded)
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }))
      .then((next) => live && setLoaded(next))

    return () => {
      live = false
    }
  }, [surface])

  if (!loaded) return <Content.Empty>Reading the skill…</Content.Empty>
  if ("error" in loaded) return <Content.Error title="The skill could not be read" message={loaded.error} />

  return <PromptwareView surface={surface} files={loaded.files} />
}
