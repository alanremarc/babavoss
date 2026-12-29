// The lines of a structured file, each with a quiet word for its kind, and the Markdown inside them and in freeform files

import type { ReactNode } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import type { Block } from "../grammar.ts"

const PLUGINS = [remarkGfm]

/** Opens a file of the skill by a link as it is written in the open file. Undefined when the skill has no such file. */
export type Follow = (target: string) => (() => void) | undefined

/** A link to another file of the skill opens it. Any other has nowhere to go from inside the frame, so it shows its address. */
function linkTo(follow: Follow) {
  return function Anchor({ href = "", children }: { href?: string; children?: ReactNode }) {
    const go = follow(href)

    return go ? (
      <button type="button" className="text-accent hover:underline" onClick={go}>
        {children}
      </button>
    ) : (
      <span title={href} className="underline decoration-line underline-offset-2">
        {children}
      </span>
    )
  }
}

export function Prose({ text, follow }: { text: string; follow: Follow }) {
  return (
    <div className="prose-text">
      <Markdown remarkPlugins={PLUGINS} components={{ a: linkTo(follow) }}>
        {text}
      </Markdown>
    </div>
  )
}

/** Markdown that stays within its line. */
function Inline({ text, follow }: { text: string; follow: Follow }) {
  return (
    <span className="inline-text">
      <Markdown
        remarkPlugins={PLUGINS}
        allowedElements={["a", "code", "em", "strong", "del"]}
        unwrapDisallowed
        components={{ a: linkTo(follow) }}
      >
        {text}
      </Markdown>
    </span>
  )
}

function Row({ kind, children }: { kind: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-3 py-1.5 sm:grid-cols-[3.75rem_minmax(0,1fr)]">
      <span className="text-meta text-soft">{kind}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function Line({ block, follow }: { block: Block; follow: Follow }) {
  const inline = (text: string) => <Inline text={text} follow={follow} />
  const strong = (text: string) => <strong className="font-semibold">{inline(text)}</strong>
  /** A name, and what is said of it. */
  const named = (name: string, text: string) => (
    <>
      <strong className="font-semibold">
        {inline(name)}
        {text && ":"}
      </strong>{" "}
      {inline(text)}
    </>
  )

  switch (block.kind) {
    case "framing":
      return (
        <div className="mb-2 border-l-2 border-ink pl-3">
          <strong className="block font-semibold">{block.name}</strong>
          {inline(block.text)}
        </div>
      )
    case "when":
      return <h2 className="pt-5 pb-1 font-semibold">{inline(block.text)}</h2>
    case "attend":
    case "mute":
      return <Row kind={block.kind === "attend" ? "Attend" : "Mute"}>{named(block.name, block.text)}</Row>
    case "leap":
      return (
        <Row kind="Leap">
          <s className="text-soft">{inline(block.from)}</s> → {named(block.to, block.text)}
        </Row>
      )
    case "taste":
      return (
        <Row kind="Taste">
          {strong(block.winner)} &gt; {inline(block.loser)}
          {block.text && <div>{inline(block.text)}</div>}
          <div className="mt-1 grid gap-x-4 gap-y-1 text-note sm:grid-cols-2">
            {(
              [
                ["Reject", block.reject],
                ["Prefer", block.prefer],
              ] as const
            ).map(([side, text]) => (
              <div key={side}>
                <span className="block text-meta text-soft">{side}</span>
                {text ? inline(text) : "–"}
              </div>
            ))}
          </div>
        </Row>
      )
    case "open": {
      const go = follow(block.target)

      return (
        <Row kind="Open">
          {strong(block.when)} →{" "}
          {go ? (
            <button type="button" className="text-accent hover:underline" onClick={go}>
              {block.target.split("/").pop()}
            </button>
          ) : (
            block.target
          )}{" "}
          {inline(block.text)}
        </Row>
      )
    }
    case "boundary":
      return <Row kind="Boundary">{inline(block.text)}</Row>
    case "text":
      return (
        <div className="py-1.5">
          <Prose text={block.text} follow={follow} />
        </div>
      )
  }
}
