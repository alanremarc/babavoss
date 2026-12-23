// The panel of a canvas: the question while nothing is picked, else the one card or link that is, or a card being written

import { useState, type ReactNode } from "react"
import { XIcon } from "lucide-react"
import type { BabaView } from "babavoss/contracts"
import { Button, Input, Sidebar, Textarea } from "babavoss/ui"
import { canvasFacts, type CanvasFacts, type CardFact, type LinkFact } from "../facts.ts"

export type Picked = { readonly kind: "card"; readonly id: string } | { readonly kind: "link"; readonly from: string; readonly to: string } | null

/** A card the person is writing and has not added yet, and where it will go. */
export interface Draft {
  readonly near?: string
  readonly at?: { readonly x: number; readonly y: number }
}

/** Sends one action. Gives the new view, or null when the canvas refused. */
export type Run = (action: string, payload: unknown) => Promise<BabaView | null>

function Sheet({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2.5 p-2.5">{children}</div>
}

const hint = "text-meta text-muted-foreground"

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? "" : "s"}`

export function AboutPanel({ facts, offered, run }: { facts: CanvasFacts; offered: ReadonlySet<string>; run: Run }) {
  const groups = facts.groups.filter((group) => group.length > 1).length

  return (
    <Sheet>
      <Sidebar.Field label="Question" stacked>
        <Textarea
          key={facts.about}
          aria-label="Question"
          defaultValue={facts.about}
          placeholder="What does this canvas explore?"
          disabled={!offered.has("about")}
          onBlur={(event) => {
            const text = event.target.value.trim()

            if (text && text !== facts.about) {
              void run("about", { text })
            }
          }}
        />
      </Sidebar.Field>
      <p className={`${hint} tabular-nums`}>
        {count(facts.cards.length, "card")} · {count(groups, "group")} · {count(facts.links.length, "link")}
      </p>
      <p className={hint}>Double-click the canvas to add a card. Drag a card to move it: cards that stand close form a group.</p>
    </Sheet>
  )
}

export function DraftPanel({ draft, run, onAdded, onCancel }: { draft: Draft; run: Run; onAdded: (id: string | null) => void; onCancel: () => void }) {
  const [title, setTitle] = useState("")
  const [text, setText] = useState("")

  const add = async () => {
    const view = await run("add", {
      title,
      text,
      ...(draft.near ? { near: draft.near } : {}),
      ...(draft.at ? draft.at : {}),
    })

    if (view) {
      const added = [...canvasFacts(view.facts).cards].sort((a, b) => Number(b.id.slice(1)) - Number(a.id.slice(1)))[0]

      onAdded(added?.id ?? null)
    }
  }

  return (
    <Sheet>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        <Sidebar.Field label="Title" stacked>
          <Input aria-label="Title" autoFocus value={title} placeholder="One idea" onChange={(event) => setTitle(event.target.value)} />
        </Sidebar.Field>
        <Sidebar.Field label="Text" stacked>
          <Textarea aria-label="Text" value={text} placeholder="What the idea needs, no more" onChange={(event) => setText(event.target.value)} />
        </Sidebar.Field>
        <p className={hint}>{draft.near ? `It goes beside ${draft.near}, into its group.` : draft.at ? "It goes where you clicked." : "It starts a new group."}</p>
        <div className="flex gap-1.5">
          <Button type="submit" size="sm" disabled={title.trim() === ""}>
            Add card
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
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
  const canWrite = offered.has("write")

  return (
    <>
      <Sheet>
        <Sidebar.Field label="Title" stacked>
          <Input
            key={`${card.id} ${card.title}`}
            aria-label="Title"
            defaultValue={card.title}
            disabled={!canWrite}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.currentTarget.blur()
              }
            }}
            onBlur={(event) => {
              const title = event.target.value.trim()

              if (title && title !== card.title) {
                void run("write", { id: card.id, title })
              }
            }}
          />
        </Sidebar.Field>
        <Sidebar.Field label="Text" stacked>
          <Textarea
            key={`${card.id} ${card.text}`}
            aria-label="Text"
            defaultValue={card.text}
            disabled={!canWrite}
            onBlur={(event) => {
              const text = event.target.value.trim()

              if (text !== card.text) {
                void run("write", { id: card.id, text })
              }
            }}
          />
        </Sidebar.Field>
        <div className="flex flex-wrap gap-1.5">
          {offered.has("link") && (
            <Button size="sm" variant={linking ? "default" : "outline"} aria-pressed={linking} onClick={onLink}>
              {linking ? "Click the card it points to" : "Link to…"}
            </Button>
          )}
          {offered.has("add") && !linking && (
            <Button size="sm" variant="outline" onClick={onAddBeside}>
              Card beside
            </Button>
          )}
          {offered.has("remove") && !linking && (
            <Button size="sm" variant="destructive" onClick={() => void run("remove", { id: card.id })}>
              Remove
            </Button>
          )}
        </div>
      </Sheet>
      {links.length > 0 && (
        <Sidebar.Section title="Links">
          <ul className="flex flex-col gap-1">
            {links.map((link) => {
              const out = link.from === card.id
              const other = out ? link.to : link.from

              return (
                <li key={`${link.from} ${link.to}`} className="flex h-6 min-w-0 items-center gap-1.5 text-body">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-start hover:text-primary" onClick={() => onPickLink(link)}>
                    <span aria-hidden className="shrink-0 text-muted-foreground">
                      {out ? "→" : "←"}
                    </span>
                    <span className="shrink-0 font-mono text-meta text-subtle-foreground tabular-nums">{other}</span>
                    <span className="min-w-0 truncate">{titles.get(other)}</span>
                    {link.label && <span className="min-w-0 shrink-[2] truncate text-meta text-muted-foreground">{link.label}</span>}
                  </button>
                  {offered.has("unlink") && (
                    <Button size="icon-xs" variant="ghost" tip="Remove link" onClick={() => void run("unlink", { from: link.from, to: link.to })}>
                      <XIcon />
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </Sidebar.Section>
      )}
    </>
  )
}

export function LinkPanel({ link, facts, offered, run }: { link: LinkFact; facts: CanvasFacts; offered: ReadonlySet<string>; run: Run }) {
  const titles = new Map(facts.cards.map((one) => [one.id, one.title]))

  return (
    <Sheet>
      <p className="text-body">
        {titles.get(link.from)} <span className="text-muted-foreground">→</span> {titles.get(link.to)}
      </p>
      <Sidebar.Field label="How it bears on it" stacked>
        <Input
          key={`${link.from} ${link.to} ${link.label}`}
          aria-label="How it bears on it"
          autoFocus
          defaultValue={link.label}
          placeholder="so, because, but, example of"
          disabled={!offered.has("link")}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur()
            }
          }}
          onBlur={(event) => {
            const label = event.target.value.trim()

            if (label !== link.label) {
              void run("link", { from: link.from, to: link.to, label })
            }
          }}
        />
      </Sidebar.Field>
      {offered.has("unlink") && (
        <div>
          <Button size="sm" variant="destructive" onClick={() => void run("unlink", { from: link.from, to: link.to })}>
            Remove link
          </Button>
        </div>
      )}
    </Sheet>
  )
}
