// The screen of a canvas: its view drawn on a board, a panel for the card or link that is picked, and buttons to add and to link

import { useCallback, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { Link2Icon, PlusIcon, ScanIcon } from "lucide-react"
import { canvasFacts } from "../facts.ts"
import { Board } from "./board.tsx"
import { AboutPanel, Button, CardPanel, DraftPanel, LinkPanel } from "./panel.tsx"
import type { Draft, Picked, Run } from "./panel.tsx"

const ROUTE = "/"

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The session's view, kept up to date, and the one way to act on it. The screen holds no other copy of the work. */
function useSession(screen: BabavossScreen) {
  const [current, setCurrent] = useState<ScreenView | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** An answer can arrive after a newer one, so an older gen never replaces a newer. */
  const take = useCallback((next: ScreenView) => {
    setCurrent((now) => (next.view.route !== ROUTE || (now && next.gen < now.gen) ? now : next))
  }, [])

  useEffect(() => {
    const stop = screen.subscribe(take)

    screen.view(ROUTE).then(take, (err: unknown) => setError(messageOf(err)))

    return stop
  }, [screen, take])

  /** Gives the new view, or null when the canvas refused or could not be reached. The reason is then in `error`. */
  const run: Run = async (action, payload) => {
    try {
      const { gen, result, view } = await screen.act(action, payload, { route: ROUTE })

      if (!result.ok) {
        setError(result.reason)

        return null
      }
      const next = view?.route === ROUTE ? { gen, view } : await screen.view(ROUTE)

      take(next)
      setError(null)

      return next.view
    } catch (err) {
      setError(messageOf(err))

      return null
    }
  }

  return { view: current?.view ?? null, run, error, forgetError: () => setError(null) }
}

function Page({ screen }: { screen: BabavossScreen }) {
  const { view, run, error, forgetError } = useSession(screen)
  const [picked, setPicked] = useState<Picked>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  /** The card a new link starts from, while the person chooses where it points. */
  const [linking, setLinking] = useState<string | null>(null)
  const [fit, setFit] = useState(0)

  /** Turns the panel to one thing. What was half done with another ends here. */
  const show = (next: { readonly picked?: Picked; readonly draft?: Draft }) => {
    setPicked(next.picked ?? null)
    setDraft(next.draft ?? null)
    setLinking(null)
    forgetError()
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return
      }
      if (linking) {
        setLinking(null)
      } else {
        setDraft(null)
        setPicked(null)
      }
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [linking])

  if (!view) {
    return <p className="flex h-full items-center justify-center text-soft">{error ?? ""}</p>
  }

  const facts = canvasFacts(view.facts)
  const offered: ReadonlySet<string> = new Set(view.actions.map((action) => action.name))
  const card = picked?.kind === "card" ? facts.cards.find((one) => one.id === picked.id) : undefined
  const link =
    picked?.kind === "link" ? facts.links.find((one) => one.from === picked.from && one.to === picked.to) : undefined

  const pickCard = (id: string) => {
    if (!linking || linking === id) {
      show({ picked: { kind: "card", id } })

      return
    }
    const from = linking

    setLinking(null)
    void run("link", { from, to: id }).then((made) => {
      if (made) {
        show({ picked: { kind: "link", from, to: id } })
      }
    })
  }

  const startLink = () => setLinking(linking || !card ? null : card.id)

  return (
    <main className="relative h-full">
      <Board
        facts={facts}
        picked={picked}
        linking={linking}
        fit={fit}
        onPickCard={pickCard}
        onPickLink={(from, to) => show({ picked: { kind: "link", from, to } })}
        onPickNothing={() => show({})}
        {...(offered.has("move") ? { onMove: (id: string, x: number, y: number) => run("move", { id, x, y }) } : {})}
        {...(offered.has("add") ? { onAddAt: (x: number, y: number) => show({ draft: { at: { x, y } } }) } : {})}
      />

      <h1 className="pointer-events-none absolute top-3 left-4 max-w-[calc(100%-2rem)] truncate text-title font-semibold sm:max-w-[calc(100%-20rem)]">
        {view.title}
      </h1>

      <aside
        data-panel
        className="absolute inset-x-3 bottom-14 max-h-2/5 overflow-y-auto rounded-xl border border-line bg-card shadow-float sm:top-3 sm:right-3 sm:bottom-auto sm:left-auto sm:max-h-[calc(100%-5rem)] sm:w-64"
      >
        {draft ? (
          <DraftPanel
            draft={draft}
            run={run}
            onCancel={() => show({})}
            onAdded={(id) => show(id ? { picked: { kind: "card", id } } : {})}
          />
        ) : card ? (
          <CardPanel
            key={card.id}
            card={card}
            facts={facts}
            offered={offered}
            linking={linking === card.id}
            run={run}
            onLink={startLink}
            onAddBeside={() => show({ draft: { near: card.id } })}
            onPickLink={(one) => show({ picked: { kind: "link", from: one.from, to: one.to } })}
          />
        ) : link ? (
          <LinkPanel key={`${link.from} ${link.to}`} link={link} facts={facts} offered={offered} run={run} />
        ) : (
          <AboutPanel facts={facts} offered={offered} run={run} />
        )}
        <p role="status" className="min-h-4 px-3 pb-3 text-meta text-danger">
          {error ?? ""}
        </p>
      </aside>

      <div
        role="toolbar"
        aria-label="Canvas"
        className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-lg border border-line bg-card p-1 shadow-float"
      >
        <Button
          icon
          tone="quiet"
          title={card ? `Add a card beside ${card.id}` : "Add a card"}
          disabled={!offered.has("add")}
          onClick={() => show({ draft: card ? { near: card.id } : {} })}
        >
          <PlusIcon size={14} />
        </Button>
        <Button
          icon
          tone={linking ? "main" : "quiet"}
          title={card ? "Link this card to another" : "Pick a card to link it"}
          aria-pressed={linking !== null}
          disabled={!card || !offered.has("link")}
          onClick={startLink}
        >
          <Link2Icon size={14} />
        </Button>
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <Button
          icon
          tone="quiet"
          title="Show all cards"
          disabled={facts.cards.length === 0}
          onClick={() => setFit((n) => n + 1)}
        >
          <ScanIcon size={14} />
        </Button>
      </div>
    </main>
  )
}

const screen = window.__babavossScreen
const root = createRoot(document.getElementById("app")!)

root.render(screen ? <Page screen={screen} /> : <p className="p-4 text-soft">Open this page with babavoss open.</p>)
