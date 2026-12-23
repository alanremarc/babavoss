// The screen of a canvas: its view drawn on a stage, a panel for the card or link that is picked, and tools to add and to link

import "./styles.css"
import { useEffect, useState } from "react"
import { Link2Icon, PlusIcon, ScanIcon } from "lucide-react"
import { Button, Frame, Header, mountScreen, Toolbar, useBaba } from "babavoss/ui"
import { canvasFacts } from "../facts.ts"
import { Board } from "./board.tsx"
import { AboutPanel, CardPanel, DraftPanel, LinkPanel, type Draft, type Picked, type Run } from "./panel.tsx"

function Page() {
  const { view, offered, act, error } = useBaba("/")
  const [picked, setPicked] = useState<Picked>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  /** The card a new link starts from, while the person chooses where it points. */
  const [linking, setLinking] = useState<string | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [fit, setFit] = useState(0)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return
      }
      if (linking) {
        setLinking(null)
      } else if (draft) {
        setDraft(null)
      } else {
        setPicked(null)
      }
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [linking, draft])

  if (!view) {
    return null
  }

  const facts = canvasFacts(view.facts)
  const card = picked?.kind === "card" ? facts.cards.find((one) => one.id === picked.id) : undefined
  const link = picked?.kind === "link" ? facts.links.find((one) => one.from === picked.from && one.to === picked.to) : undefined

  const run: Run = async (action, payload) => {
    try {
      const answer = await act(action, payload)

      setRefusal(answer.result.ok ? null : answer.result.reason)

      return answer.result.ok ? (answer.view ?? view) : null
    } catch (err) {
      setRefusal(err instanceof Error ? err.message : String(err))

      return null
    }
  }

  const pickCard = (id: string) => {
    setDraft(null)
    if (!linking || linking === id) {
      setLinking(null)
      setPicked({ kind: "card", id })

      return
    }
    const from = linking

    setLinking(null)
    void run("link", { from, to: id }).then((made) => {
      if (made) {
        setPicked({ kind: "link", from, to: id })
      }
    })
  }

  const panel = draft ? (
    <DraftPanel
      draft={draft}
      run={run}
      onCancel={() => setDraft(null)}
      onAdded={(id) => {
        setDraft(null)
        setPicked(id ? { kind: "card", id } : null)
      }}
    />
  ) : card ? (
    <CardPanel
      card={card}
      facts={facts}
      offered={offered}
      linking={linking === card.id}
      run={run}
      onLink={() => setLinking(linking ? null : card.id)}
      onAddBeside={() => setDraft({ near: card.id })}
      onPickLink={(one) => setPicked({ kind: "link", from: one.from, to: one.to })}
    />
  ) : link ? (
    <LinkPanel link={link} facts={facts} offered={offered} run={run} />
  ) : (
    <AboutPanel facts={facts} offered={offered} run={run} />
  )

  return (
    <Frame.Canvas
      id="canvas"
      identity={<Header.Title>{facts.about || "A canvas without a question"}</Header.Title>}
      panelTitle={draft ? "New card" : card ? `Card ${card.id}` : link ? "Link" : "Canvas"}
      panel={
        <>
          {panel}
          <p role="status" className="min-h-4 px-2.5 pb-2.5 text-meta text-destructive">
            {refusal ?? error ?? ""}
          </p>
        </>
      }
      toolbar={
        <Toolbar.Floating label="Canvas tools">
          <Button size="icon-sm" variant="ghost" tip={card ? `Add a card beside ${card.id}` : "Add a card"} disabled={!offered.has("add")} onClick={() => setDraft(card ? { near: card.id } : {})}>
            <PlusIcon />
          </Button>
          <Button
            size="icon-sm"
            variant={linking ? "secondary" : "ghost"}
            tip={card ? "Link this card to another" : "Pick a card to link it"}
            aria-pressed={Boolean(linking)}
            disabled={!card || !offered.has("link")}
            onClick={() => setLinking(linking ? null : (card?.id ?? null))}
          >
            <Link2Icon />
          </Button>
          <Toolbar.Divider />
          <Button size="icon-sm" variant="ghost" tip="Show all cards" disabled={facts.cards.length === 0} onClick={() => setFit((n) => n + 1)}>
            <ScanIcon />
          </Button>
        </Toolbar.Floating>
      }
    >
      <Board
        facts={facts}
        picked={picked}
        linking={linking}
        fit={fit}
        onPickCard={pickCard}
        onPickLink={(from, to) => {
          setDraft(null)
          setLinking(null)
          setPicked({ kind: "link", from, to })
        }}
        onPickNothing={() => {
          setLinking(null)
          setPicked(null)
        }}
        {...(offered.has("move") ? { onMove: (id: string, x: number, y: number) => run("move", { id, x, y }) } : {})}
        {...(offered.has("add")
          ? {
              onAddAt: (x: number, y: number) => {
                setLinking(null)
                setDraft({ at: { x, y } })
              },
            }
          : {})}
      />
    </Frame.Canvas>
  )
}

mountScreen(Page)
