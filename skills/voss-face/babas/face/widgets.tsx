// The expression inside one tile. A live source uses exactly the same vocabulary as a literal.
import { Check, Minus, X } from "lucide-react"
import { createContext, useContext, useState } from "react"
import { Diagram, Facts, Inline, Link, Page, Progress, Status, Text } from "voss"
import { shownSteps, work } from "./agenda.ts"
import { label } from "./model.ts"
import type { Item, Leaf, Row, Step } from "./model.ts"

import { Paged } from "./paging.tsx"
import type { Box, Sheet } from "./layout.ts"

export const GridInfo = createContext<(Box & { cells: Sheet; page: number; pages: number; total: number }) | null>(null)

function Viewport() {
  const view = useContext(GridInfo)
  if (!view) return null
  const cells = Array.from(view.cells.values())
  const rows = new Set(cells.map((c) => c.y)).size
  const columns = cells.filter((c) => c.y === 0).length
  const rail = rows > 1 && cells.some((c) => c.x === 0 && c.height === view.height)
  return (
    <>
      <Text size="display" strong className="face-number">
        {window.innerWidth} × {window.innerHeight}{" "}
        <Text as="span" size="small" tone="muted">
          px
        </Text>
      </Text>
      <Facts
        rows={{
          Stage: view.width + " × " + view.height + " px",
          Grid: rail ? "Rail + " + (columns - 1) + " × " + rows : columns + " × " + rows,
          Widgets: cells.length + " of " + view.total,
          ...(view.pages > 1 ? { Page: view.page + 1 + " of " + view.pages } : {}),
        }}
      />
    </>
  )
}

type Embed = Extract<Leaf, { kind: "baba" }>
const key = (thread: string, w: Embed) => ["face", location.pathname, thread, w.id, w.url].join(" ")
function sameBaba(url: unknown, w: Embed): url is string {
  return typeof url === "string" && url.split("?")[0] === w.url.split("?")[0] && url.length <= 8192
}
export function currentView(thread: string, w: Embed) {
  const saved = sessionStorage.getItem(key(thread, w))
  return sameBaba(saved, w) ? saved : w.url
}

function Framed({ thread, w }: { thread: string; w: Embed }) {
  // Reading storage on every render would reload the child after its own navigation.
  const [start] = useState(() => currentView(thread, w))
  return (
    <div className="face-embed">
      <Page
        url={"/_/embed" + start}
        title={label(w)}
        onMessage={(data) => {
          if (
            data &&
            typeof data === "object" &&
            "type" in data &&
            data.type === "voss:frame" &&
            "url" in data &&
            sameBaba(data.url, w)
          )
            sessionStorage.setItem(key(thread, w), data.url)
        }}
      />
    </div>
  )
}

const Label = ({ row }: { row: Row }) => (row.url ? <Link href={row.url}>{row.label}</Link> : row.label)

function Milestones({ w }: { w: Extract<Leaf, { kind: "timeline" }> }) {
  return (
    <ol className="face-timeline">
      {w.rows.map((row, i) => {
        const phase = w.current === undefined ? undefined : i === w.current ? "now" : i < w.current ? "past" : "future"
        const words = [phase === "now" ? "Now" : phase === "future" ? "Proposed" : "", row.value]
          .filter(Boolean)
          .join(" · ")
        const when = (words || row.state) && (
          <Inline between wrap={false}>
            <Text as="span" size="small" tone="muted" className="face-when">
              {words}
            </Text>
            {row.state && <Status value={row.state} />}
          </Inline>
        )
        return (
          <li key={i} data-phase={phase} aria-current={phase === "now" ? "step" : undefined}>
            <span className="face-point" aria-hidden>
              {phase === "past" && <Check size={10} strokeWidth={3} />}
            </span>
            {phase === "past" ? (
              <div className="face-past">
                <Text strong>
                  <Label row={row} />
                </Text>
                {when}
              </div>
            ) : (
              <>
                {when}
                <Text strong>
                  <Label row={row} />
                </Text>
              </>
            )}
            {row.detail && (
              <Text size="small" tone="muted" className="face-detail">
                {row.detail}
              </Text>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function StepLine({ step, all }: { step: Step & { count?: string }; all: boolean }) {
  const { state, detail } = step
  return (
    <>
      <span className="face-point" data-state={state} aria-hidden>
        {state === "done" && <Check size={10} strokeWidth={3} />}
        {state === "dropped" && <Minus size={10} strokeWidth={3} />}
        {state === "blocked" && <X size={10} strokeWidth={3} />}
      </span>
      <div className="face-past">
        <Text strong={state === "now" || !!step.count} tone={state === "done" ? "muted" : undefined}>
          {state === "dropped" ? <s>{step.label}</s> : step.label}
          {state && <span className="sr-only">, {state}</span>}
        </Text>
        {step.count && (
          <Text as="span" size="small" tone="muted">
            {step.count}
          </Text>
        )}
      </div>
      {detail && (all || state === "now" || state === "blocked") && (
        <Text size="small" tone="muted" className="face-detail">
          {detail}
        </Text>
      )}
    </>
  )
}

function Agenda({ w, all }: { w: Extract<Leaf, { kind: "agenda" }>; all: boolean }) {
  const steps = work(w.steps)
  const over = steps.filter((s) => s.state === "done" || s.state === "dropped").length
  return (
    <>
      <div className="face-strip">
        <div aria-hidden>
          {steps.map((s) => (
            <i key={s.id} data-state={s.state} />
          ))}
        </div>
        <Text as="span" size="small" tone="muted">
          {over} of {steps.length}
        </Text>
      </div>
      <ol className="face-agenda">
        {shownSteps(w.steps, all).map(({ step, steps }) => (
          <li key={step.id} aria-current={step.state === "now" && !steps.length ? "step" : undefined}>
            <StepLine step={step} all={all} />
            {steps.length > 0 && (
              <ol>
                {steps.map((s) => (
                  <li key={s.id} aria-current={s.state === "now" ? "step" : undefined}>
                    <StepLine step={s} all={all} />
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ol>
    </>
  )
}

function Body({ w, focused }: { w: Leaf; focused: boolean }) {
  switch (w.kind) {
    case "agenda":
      return <Agenda w={w} all={focused} />
    case "viewport":
      return <Viewport />
    case "status":
      return (
        <Text size="title" strong role="status">
          {w.body}
        </Text>
      )
    case "text":
      return <Text selectable>{w.body}</Text>
    case "metric":
      return (
        <>
          <Text size="display" strong className="face-number">
            {w.value}
          </Text>
          {w.detail && <Text tone="muted">{w.detail}</Text>}
        </>
      )
    case "progress":
      return (
        <>
          <Text size="display" strong className="face-number">
            {Math.round(w.value * 100)}%
          </Text>
          <Progress value={w.value} label={label(w)} />
        </>
      )
    case "artifact":
      return (
        <pre>
          <code>{w.body}</code>
        </pre>
      )
    case "timeline":
      return <Milestones w={w} />
    case "collection":
    case "comparison":
      return (
        <ol className="face-rows">
          {w.rows.map((r, i) => (
            <li key={i}>
              <Inline between>
                <Text strong={!!r.detail}>
                  <Label row={r} />
                </Text>
                {(r.value || r.state) && (
                  <Inline>
                    {r.value && (
                      <Text size="small" tone="muted">
                        {r.value}
                      </Text>
                    )}
                    {r.state && <Status value={r.state} />}
                  </Inline>
                )}
              </Inline>
              {r.detail && (
                <Text size="small" tone="muted">
                  {r.detail}
                </Text>
              )}
            </li>
          ))}
        </ol>
      )
  }
}

function Content({ w, thread, focused }: { w: Leaf; thread: string; focused: boolean }) {
  if (w.kind === "diagram")
    return (
      <div className="face-diagram">
        <Diagram label={label(w)} turn>
          {w.body}
        </Diagram>
      </div>
    )
  if (w.kind === "baba") return <Framed key={w.url} w={w} thread={thread} />
  if (w.kind === "drawing")
    return (
      <figure>
        <svg role="img" aria-label={w.drawing.alt} viewBox={`0 0 ${w.drawing.width} ${w.drawing.height}`} fill="none">
          {w.drawing.paths.map(({ d, weight, ink, fill }, i) => {
            const color =
              ink === "accent" ? "var(--selection)" : ink === "muted" ? "var(--muted-foreground)" : "currentColor"
            return (
              <path
                key={i}
                d={d}
                fill={fill ? color : "none"}
                stroke={fill ? "none" : color}
                strokeWidth={weight ?? 1}
              />
            )
          })}
        </svg>
        {w.caption && <figcaption>{w.caption}</figcaption>}
      </figure>
    )
  return (
    <Paged name={label(w)} current={present(w)}>
      <Body w={w} focused={focused} />
    </Paged>
  )
}

/** Where the present is, so a long list opens at it. */
function present(w: Leaf) {
  if (w.kind === "timeline") return w.current
  if (w.kind !== "agenda") return
  const now = work(w.steps).findIndex((s) => s.state === "now")
  return now < 0 ? undefined : now
}

/** What the sources of a composition hold now. One that cannot be read leaves the others alone. */
export type Readings = Record<string, { leaf?: Leaf; error?: string }>
export const Sources = createContext<Readings | undefined>(undefined)

export function Expression({ item, thread, focused }: { item: Item; thread: string; focused: boolean }) {
  const readings = useContext(Sources)
  if (item.kind !== "source") return <Content w={item} thread={thread} focused={focused} />
  const { leaf, error } = readings?.[item.id] ?? {}
  if (leaf) return <Content w={leaf} thread={thread} focused={focused} />
  return (
    <div className="face-pages">
      {error ? (
        <Text tone="danger" role="alert">
          {error}
        </Text>
      ) : (
        <Text tone="muted">{readings ? "Waiting for a reading" : "Reading…"}</Text>
      )}
    </div>
  )
}
