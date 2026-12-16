// Imagine's home: the board picker. Every board in the project, one file each, in two groups: the tracked boards in
// canvases/ and this worktree's own in .local/canvases/. A row names its title and file, how many widgets it holds, and how
// many boards it links to and is linked from; it opens the board's stage. New board makes a draft and opens it.
import { useState } from "react"
import { LayoutTemplate, Plus } from "lucide-react"
import { Button, Content, Frame, Header } from "babavoss/ui"
import { useLive, useTab } from "babavoss/ui"

type BoardRow = {
  at: string
  source: "tracked" | "local"
  name: string
  title: string
  file: string
  widgets: number
  links: string[]
  linkedFrom: string[]
}
type Home = { boards: BoardRow[]; broken?: string }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`

/** A row's counts: widgets always, the links out and in only where there are some. */
const countsOf = (b: BoardRow) =>
  [
    plural(b.widgets, "widget"),
    b.links.length > 0 && `→ ${b.links.length}`,
    b.linkedFrom.length > 0 && `← ${b.linkedFrom.length}`,
  ]
    .filter(Boolean)
    .join(" · ")

function Group({ title, where, boards }: { title: string; where: string; boards: BoardRow[] }) {
  const { navigate } = useTab()

  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="flex items-center gap-2 text-meta font-medium text-muted-foreground">
        {title}
        <code className="font-mono font-normal text-muted-foreground/70">{where}</code>
        {boards.length > 0 && <span className="font-normal text-muted-foreground/60 tabular-nums">{boards.length}</span>}
      </h2>
      {boards.length === 0 ? (
        <p className="text-meta text-muted-foreground">None.</p>
      ) : (
        <div className="-mx-2 flex flex-col">
          {boards.map((b) => (
            <Content.Row
              key={b.at}
              quiet
              drill
              leading={<LayoutTemplate className="size-3.5 text-muted-foreground/70" />}
              title={b.title || b.name}
              subtitle={<span className="font-mono">{b.file}</span>}
              meta={<span title={`${plural(b.links.length, "board")} linked to, linked from ${plural(b.linkedFrom.length, "board")}`}>{countsOf(b)}</span>}
              onClick={() => navigate(b.at)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

export default function HomePage() {
  const { address, call, navigate } = useTab()
  const { view: d } = useLive<Home>("/")
  const [making, setMaking] = useState(false)

  if (!d) return null

  const create = async () => {
    const slug = `board-${Math.random().toString(36).slice(2, 6)}`

    setMaking(true)
    const answer = await call("/", "create_board", { source: "local", name: slug, title: `Board ${d.boards.length + 1}`, state: "" })

    setMaking(false)
    if (answer.outcome === "written") navigate(`/boards/local/${slug}`)
  }

  return (
    <Frame.Sheet
      headerNav={<Header.Title>Imagine</Header.Title>}
      headerTools={
        <>
          <Button variant="ghost" size="sm" disabled={making} onClick={() => void create()}>
            <Plus className="size-3.5" /> New board
          </Button>
          <Header.Copy uri={address} />
        </>
      }
    >
      <Content.Prose wide>
        {d.broken && <p className="text-meta text-destructive">{d.broken}</p>}
        <Group title="Project boards" where="canvases/" boards={d.boards.filter((b) => b.source === "tracked")} />
        <Group title="Draft boards" where=".local/canvases/" boards={d.boards.filter((b) => b.source === "local")} />
      </Content.Prose>
    </Frame.Sheet>
  )
}
