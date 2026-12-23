// Level 4 · Primitive: one cue, leap, or taste axis magnified with full explanation, Reject/Prefer pair, and grounded source

import type { ReactNode } from "react"
import { ArrowDownIcon, ChevronDownIcon, ChevronUpIcon } from "lucide-react"
import { Button, cn, Content } from "babavoss/ui"
import type { SkillDetailView } from "../../../sdk/contracts/index.ts"
import { kindOf, paths, type Primitive } from "../../core/zoom.ts"
import { useStudio } from "../../tab/context.ts"
import { Column, Kicker, Label, Rows, Run, STRUCK, ZoomRow } from "./parts.tsx"

const KICKER = {
  attend: { text: "Attend · a signal to foreground", tone: "text-success" },
  mute: { text: "Mute · a reflex to disarm", tone: "text-destructive" },
  leap: { text: "Leap in judgement", tone: undefined },
  taste: { text: "Taste · what is sacrificed", tone: undefined },
} as const

const HERO = "text-title font-semibold tracking-tight text-pretty"
const BODY = "text-large text-pretty text-foreground/85"

function Pair({ label, tone, text, missing }: { readonly label: string; readonly tone: string; readonly text: string; readonly missing: string }) {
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

function Body({ primitive, hero }: { readonly primitive: Primitive; readonly hero: string }): ReactNode {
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
  readonly skill: SkillDetailView
  readonly primitive: Primitive
  readonly position: { readonly n: number; readonly of: number }
  readonly previous?: string
  readonly next?: string
}) {
  const { navigate } = useStudio()
  const { item } = primitive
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

        {source && (
          <section className="border-t border-border/60 pt-2">
            <Rows>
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
            </Rows>
          </section>
        )}
      </Column>
    </Content.Prose>
  )
}
