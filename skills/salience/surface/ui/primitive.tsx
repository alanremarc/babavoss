// Level 4 · Primitive: one cue, leap or taste axis alone on the stage, read whole — a leap from its naive prior to its
// consequence, a taste axis down to its reject and prefer pair. Its grounded line and the person's flag are a labelled
// line each under it; ↑ and ↓ step to the framing's next primitive at the same magnification.
import type { ReactNode } from "react"
import { ArrowDownIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { Button, Content, cn } from "babavoss/kit"
import { useTab } from "babavoss/ui"
import type { SkillDetailView } from "../src/surface.ts"
import { headlineOf, kindOf, paths, type Primitive } from "../src/zoom.ts"
import { Column, Kicker, Label, Rows, Run, STRUCK, ZoomRow, useFlag } from "./parts.tsx"

const KICKER = {
  attend: { text: "Attend · a signal to foreground", tone: "text-success" },
  mute: { text: "Mute · a reflex to disarm", tone: "text-destructive" },
  leap: { text: "Leap in judgement", tone: undefined },
  taste: { text: "Taste · what is sacrificed", tone: undefined },
} as const

const HERO = "text-title font-semibold tracking-tight text-pretty"
const BODY = "text-large text-pretty text-foreground/85"

function Pair({ label, tone, text, missing }: { label: string; tone: string; text: string; missing: string }) {
  return (
    <div className="flex items-baseline gap-2.5 py-2">
      <dt className="flex">
        <Label tone={tone}>{label}</Label>
      </dt>
      <dd className={cn("min-w-0 flex-1 text-body text-pretty", text ? "text-foreground/90" : "text-muted-foreground italic")}>
        {text ? <Run text={text} /> : missing}
      </dd>
    </div>
  )
}

function Body({ primitive, hero }: { primitive: Primitive; hero: string }): ReactNode {
  if (primitive.section === "cue") {
    return (
      <>
        <h2 className={hero}>
          <Run text={primitive.item.signal} />
        </h2>
        {primitive.item.why && (
          <p className={BODY}>
            <Run text={primitive.item.why} />
          </p>
        )}
      </>
    )
  }

  if (primitive.section === "leap") {
    return (
      <>
        <p className="text-large text-pretty text-muted-foreground line-through decoration-muted-foreground/50">
          <Run text={primitive.item.naive} />
        </p>
        <ArrowDownIcon aria-label="leaps to" className="size-icon text-muted-foreground/70" />
        <h2 className={hero}>
          <Run text={primitive.item.leap} />
        </h2>
        {primitive.item.consequence && (
          <p className={BODY}>
            <Run text={primitive.item.consequence} />
          </p>
        )}
      </>
    )
  }

  return (
    <>
      <h2 className={hero}>
        <Run text={primitive.item.winner} />
      </h2>
      <p className="text-large text-pretty text-muted-foreground">
        <span className="mr-1.5 font-mono text-badge tracking-wide uppercase">over</span>
        <Run text={primitive.item.loser} />
      </p>
      <dl className="mt-2 flex flex-col divide-y divide-border/60 border-t border-border/60">
        <Pair label="reject" tone="text-destructive" text={primitive.item.reject} missing="No anti-exemplar is anchored." />
        <Pair label="prefer" tone="text-success" text={primitive.item.prefer} missing="No target is anchored." />
      </dl>
    </>
  )
}

export function PrimitiveLevel({
  skill,
  primitive,
  position,
  previous,
  next,
}: {
  skill: SkillDetailView
  primitive: Primitive
  position: { n: number; of: number }
  previous?: string
  next?: string
}) {
  const { navigate } = useTab()
  const flag = useFlag(skill.slug)
  const { item, section } = primitive
  const kicker = KICKER[kindOf(primitive)]
  const source = item.source && skill.files.some((doc) => doc.file === item.source?.file) ? item.source : undefined

  return (
    <Content.Prose>
      <Column className="gap-5">
        <div className="flex items-center gap-2">
          <Kicker tone={kicker.tone}>{kicker.text}</Kicker>
          {position.of > 1 && (
            <span className="ml-auto flex items-center gap-0.5">
              <Button variant="ghost" size="icon-xs" tip="Previous in this framing (↑)" disabled={!previous} onClick={() => previous && navigate(previous)}>
                <ChevronUpIcon />
              </Button>
              <span className="px-0.5 font-mono text-badge text-muted-foreground tabular-nums">
                {position.n}/{position.of}
              </span>
              <Button variant="ghost" size="icon-xs" tip="Next in this framing (↓)" disabled={!next} onClick={() => next && navigate(next)}>
                <ChevronDownIcon />
              </Button>
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2.5">
          {item.situation && (
            <p className="text-meta text-muted-foreground">
              <span className="mr-1.5 font-mono text-badge tracking-wide uppercase">moment</span>
              <Run text={item.situation} />
            </p>
          )}
          <Body primitive={primitive} hero={cn(HERO, item.flagged ? STRUCK : "text-foreground")} />
        </div>

        <section className="border-t border-border/60 pt-2">
          <Rows>
            {source && (
              <ZoomRow
                to={paths.source(skill.slug, source.file, source.line)}
                leading={<Label>source</Label>}
                title={
                  <span className="font-mono text-meta tabular-nums">
                    {source.file}
                    {source.line === undefined ? "" : `:${source.line}`}
                  </span>
                }
              />
            )}
            <button
              type="button"
              aria-pressed={item.flagged}
              onClick={() => flag(section, item.id)}
              className={cn(
                "flex cursor-pointer items-baseline gap-2.5 rounded-md px-2 py-1.5 text-start outline-none transition-colors",
                "hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]",
              )}
            >
              <Label tone={item.flagged ? "text-destructive" : undefined}>flag</Label>
              <span className={cn("text-body", item.flagged ? "text-foreground" : "text-muted-foreground")}>
                {item.flagged ? "Flagged to rethink — clear the flag" : "Flag to rethink"}
              </span>
              <span className="sr-only">: {headlineOf(primitive)}</span>
            </button>
          </Rows>
        </section>
      </Column>
    </Content.Prose>
  )
}
