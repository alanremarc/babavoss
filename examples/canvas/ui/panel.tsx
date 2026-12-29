// The panel of a canvas: the question while nothing is picked, else the one card or link that is, or a card being written

import { useId, useRef, useState } from "react"
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode } from "react"
import { XIcon } from "lucide-react"
import { canvasFacts, numberOf } from "../facts.ts"
import type { CanvasFacts, CardFact, LinkFact } from "../facts.ts"

export type Picked =
  | { readonly kind: "card"; readonly id: string }
  | { readonly kind: "link"; readonly from: string; readonly to: string }
  | null

/** A card the person is writing and has not added yet, and where it will go. */
export interface Draft {
  readonly near?: string
  readonly at?: { readonly x: number; readonly y: number }
}

/** Sends one action. Gives the new view, or null when the canvas refused. */
export type Run = (action: string, payload?: unknown) => Promise<SessionView | null>

type Tone = "main" | "plain" | "quiet" | "danger"

const TONES: Readonly<Record<Tone, string>> = {
  main: "bg-accent text-on-accent enabled:hover:opacity-90",
  plain: "border border-line enabled:hover:bg-hover",
  quiet: "text-soft enabled:hover:bg-hover enabled:hover:text-ink",
  danger: "border border-line text-danger enabled:hover:bg-hover",
}

export function Button({
  tone = "plain",
  icon = false,
  title,
  ...rest
}: { tone?: Tone; icon?: boolean } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className">) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      {...rest}
      className={`inline-flex h-7 shrink-0 items-center justify-center rounded-md font-medium disabled:opacity-40 ${icon ? "w-7" : "px-2.5"} ${TONES[tone]}`}
    />
  )
}

const Sheet = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-3 p-3 pb-2">{children}</div>

const Hint = ({ children }: { children: ReactNode }) => <p className="text-meta text-soft">{children}</p>

const FIELD = "w-full rounded-md border border-line bg-field px-2 py-1.5 placeholder:text-faint disabled:opacity-60"

/** A labelled line, or a few with `lines`. */
function Field({
  label,
  lines,
  value,
  placeholder,
  disabled,
  autoFocus,
  onChange,
  onBlur,
  onKeyDown,
}: {
  label: string
  lines?: number
  value: string
  placeholder: string
  disabled?: boolean
  autoFocus?: boolean
  onChange: (value: string) => void
  onBlur?: () => void
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void
}) {
  const id = useId()
  const shared = { id, value, placeholder, disabled, autoFocus, onBlur, onKeyDown }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-meta text-soft">
        {label}
      </label>
      {lines ? (
        <textarea
          {...shared}
          rows={lines}
          className={`${FIELD} resize-y`}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input {...shared} className={FIELD} onChange={(event) => onChange(event.target.value)} />
      )}
    </div>
  )
}

/**
 * A field that shows what the view says and saves what the person typed when they leave it. While they type, a change
 * by somebody else does not touch their words. Escape gives them up. A refused text stays, so that it can be mended.
 */
function SavedField({
  value,
  empty = false,
  onSave,
  ...rest
}: {
  label: string
  lines?: number
  value: string
  placeholder: string
  disabled?: boolean
  autoFocus?: boolean
  /** Whether nothing is a text worth saving. */
  empty?: boolean
  onSave: (value: string) => Promise<unknown>
}) {
  const [typed, setTyped] = useState<string | null>(null)
  /** Beside the state, because Escape gives the words up and leaves the field before React draws again. */
  const typedNow = useRef<string | null>(null)

  const type = (next: string | null) => {
    typedNow.current = next
    setTyped(next)
  }

  const save = async () => {
    const said = typedNow.current?.trim()

    if (said === undefined || said === value || (said === "" && !empty)) {
      type(null)

      return
    }
    if (await onSave(said)) {
      type(null)
    }
  }

  return (
    <Field
      {...rest}
      value={typed ?? value}
      onChange={type}
      onBlur={() => void save()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation()
          type(null)
          event.currentTarget.blur()
        } else if (event.key === "Enter" && (!rest.lines || event.ctrlKey || event.metaKey)) {
          event.currentTarget.blur()
        }
      }}
    />
  )
}

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? "" : "s"}`

export function AboutPanel({ facts, offered, run }: { facts: CanvasFacts; offered: ReadonlySet<string>; run: Run }) {
  const [clearing, setClearing] = useState(false)
  const groups = facts.groups.filter((group) => group.length > 1).length

  return (
    <Sheet>
      <SavedField
        label="Question"
        lines={3}
        value={facts.about}
        placeholder="What does this canvas explore?"
        disabled={!offered.has("about")}
        onSave={(text) => run("about", { text })}
      />
      <p className="text-meta text-soft tabular-nums">
        {count(facts.cards.length, "card")} · {count(groups, "group")} · {count(facts.links.length, "link")}
      </p>
      <Hint>Double-click the canvas to add a card. Drag a card to move it: cards that stand close form a group.</Hint>
      {offered.has("clear") && (
        <div className="flex gap-1.5">
          {clearing ? (
            <>
              <Button tone="danger" onClick={() => void run("clear").then(() => setClearing(false))}>
                Remove all {count(facts.cards.length, "card")}
              </Button>
              <Button tone="quiet" onClick={() => setClearing(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button onClick={() => setClearing(true)}>Clear…</Button>
          )}
        </div>
      )}
    </Sheet>
  )
}

export function DraftPanel({
  draft,
  run,
  onAdded,
  onCancel,
}: {
  draft: Draft
  run: Run
  onAdded: (id: string | null) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")

  const add = async () => {
    if (title.trim() === "") {
      return
    }
    const view = await run("add", { title, text, ...(draft.near ? { near: draft.near } : {}), ...draft.at })

    if (view) {
      const newest = [...canvasFacts(view.facts).cards].sort((a, b) => numberOf(b.id) - numberOf(a.id))[0]

      onAdded(newest?.id ?? null)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.currentTarget.tagName === "INPUT" || event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      void add()
    }
  }

  // No form: a sandboxed frame can swallow its submit.
  return (
    <Sheet>
      <Field label="Title" autoFocus value={title} placeholder="One idea" onChange={setTitle} onKeyDown={onKeyDown} />
      <Field
        label="Text"
        lines={5}
        value={text}
        placeholder="What the idea needs, no more"
        onChange={setText}
        onKeyDown={onKeyDown}
      />
      <Hint>
        {draft.near
          ? `It goes beside ${draft.near}, into its group.`
          : draft.at
            ? "It goes where you clicked."
            : "It starts a new group."}
      </Hint>
      <div className="flex gap-1.5">
        <Button tone="main" disabled={title.trim() === ""} onClick={() => void add()}>
          Add card
        </Button>
        <Button tone="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </Sheet>
  )
}

export function CardPanel({
  card,
  facts,
  offered,
  linking,
  run,
  onLink,
  onAddBeside,
  onPickLink,
}: {
  card: CardFact
  facts: CanvasFacts
  offered: ReadonlySet<string>
  linking: boolean
  run: Run
  onLink: () => void
  onAddBeside: () => void
  onPickLink: (link: LinkFact) => void
}) {
  const titles = new Map(facts.cards.map((one) => [one.id, one.title]))
  const links = facts.links.filter((link) => link.from === card.id || link.to === card.id)
  const shared = { disabled: !offered.has("write") }

  return (
    <Sheet>
      <SavedField
        {...shared}
        label={`Card ${card.id}`}
        value={card.title}
        placeholder="One idea"
        onSave={(title) => run("write", { id: card.id, title })}
      />
      <SavedField
        {...shared}
        label="Text"
        lines={6}
        empty
        value={card.text}
        placeholder="What the idea needs, no more"
        onSave={(text) => run("write", { id: card.id, text })}
      />
      <div className="flex flex-wrap gap-1.5">
        {offered.has("link") && (
          <Button tone={linking ? "main" : "plain"} aria-pressed={linking} onClick={onLink}>
            {linking ? "Click the card it points to" : "Link to…"}
          </Button>
        )}
        {offered.has("add") && !linking && <Button onClick={onAddBeside}>Card beside</Button>}
        {offered.has("remove") && !linking && (
          <Button tone="danger" onClick={() => void run("remove", { id: card.id })}>
            Remove
          </Button>
        )}
      </div>
      {links.length > 0 && (
        <ul aria-label="Links" className="flex flex-col border-t border-line pt-2">
          {links.map((link) => {
            const out = link.from === card.id
            const other = out ? link.to : link.from

            return (
              <li key={`${link.from} ${link.to}`} className="flex h-7 min-w-0 items-center gap-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-start hover:text-accent"
                  onClick={() => onPickLink(link)}
                >
                  <span className="shrink-0 text-soft">{out ? "→" : "←"}</span>
                  <span className="shrink-0 font-mono text-meta text-faint">{other}</span>
                  <span className="min-w-0 truncate">{titles.get(other)}</span>
                  {link.label && <span className="min-w-0 shrink-[2] truncate text-meta text-soft">{link.label}</span>}
                </button>
                {offered.has("unlink") && (
                  <Button
                    icon
                    tone="quiet"
                    title="Remove link"
                    onClick={() => void run("unlink", { from: link.from, to: link.to })}
                  >
                    <XIcon size={12} />
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Sheet>
  )
}

export function LinkPanel({
  link,
  facts,
  offered,
  run,
}: {
  link: LinkFact
  facts: CanvasFacts
  offered: ReadonlySet<string>
  run: Run
}) {
  const titles = new Map(facts.cards.map((one) => [one.id, one.title]))

  return (
    <Sheet>
      <p>
        {titles.get(link.from)} <span className="text-soft">→</span> {titles.get(link.to)}
      </p>
      <SavedField
        label="How it bears on it"
        autoFocus
        empty
        value={link.label}
        placeholder="so, because, but, example of"
        disabled={!offered.has("link")}
        onSave={(label) => run("link", { from: link.from, to: link.to, label })}
      />
      {offered.has("unlink") && (
        <div>
          <Button tone="danger" onClick={() => void run("unlink", { from: link.from, to: link.to })}>
            Remove link
          </Button>
        </div>
      )}
    </Sheet>
  )
}
