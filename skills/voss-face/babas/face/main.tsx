// The thread is a Studio with one fixed stage. Widget identity survives changes of page, size and focus.
import { useContext, useState } from "react"
import { ArrowUpRight, Maximize2, Minimize2 } from "lucide-react"
import {
  Button,
  Inline,
  Safe,
  Segmented,
  Select,
  Stage,
  Studio,
  Text,
  field,
  mount,
  update,
  useFrame,
  useResource,
  voss,
} from "voss"
import { composition, label, members, readCanvas, readSource, validThread } from "./model.ts"
import type { Canvas, Group, Item, Widget } from "./model.ts"
import { fit } from "./layout.ts"
import type { Cell } from "./layout.ts"
import { Pager, useBox } from "./paging.tsx"
import { currentView, Expression, GridInfo, Sources } from "./widgets.tsx"
import type { Readings } from "./widgets.tsx"
import "./face.css"

type Place = { thread: string; focus: string; leave: () => void }

function remember(thread: string, id: string) {
  return ["face", location.pathname, thread, id].join(" ")
}

function GroupBody({ group, place }: { group: Group; place: Place }) {
  const key = remember(place.thread, group.id)
  const [picked, pick] = useState(() => sessionStorage.getItem(key))
  const [ref, box] = useBox()
  const selected = group.items.find((w) => w.id === picked) ?? group.items[0]!
  const inside = group.items.some((w) => w.id === place.focus)
  const tabs = group.kind === "deck"
  const options = group.items.map((w) => ({ label: label(w), value: w.id }))
  const choice = {
    label: label(group),
    value: selected.id,
    options,
    onChange: (id: string) => {
      pick(id)
      sessionStorage.setItem(key, id)
    },
  }
  const compact = options.reduce((total, o) => total + o.label.length * 8 + 24, 88) > box.width
  return (
    <div ref={ref} className="face-group">
      {tabs && (
        <div className="face-choices" hidden={inside}>
          {compact ? <Select {...choice} /> : <Segmented {...choice} />}
          <Controls w={selected} place={place} />
        </div>
      )}
      <Grid widgets={group.items} place={place} only={inside ? place.focus : tabs ? selected.id : ""} parent={group} />
    </div>
  )
}

function Controls({ w, place }: { w: Widget; place: Place }) {
  const name = label(w)
  const focused = place.focus === w.id
  return (
    <Inline gap="none" wrap={false} className="face-controls">
      {w.kind === "baba" && (
        <Button
          size="icon-sm"
          variant="ghost"
          hint={"Open " + name}
          icon={ArrowUpRight}
          onClick={() => voss.open(currentView(place.thread, w))}
        />
      )}
      <Button
        size="icon-sm"
        variant="ghost"
        hint={focused ? "Return to canvas" : "Focus " + name}
        icon={focused ? Minimize2 : Maximize2}
        onClick={() => (focused ? place.leave() : update({ focus: w.id }))}
      />
    </Inline>
  )
}

function Tile({
  w,
  place,
  cell,
  tab,
  corner,
}: {
  w: Widget
  place: Place
  cell?: Cell
  tab: boolean
  corner: boolean
}) {
  const [opened, setOpened] = useState(!!cell)
  if (!opened && !cell) return null
  if (!opened) setOpened(true)
  const inside = "items" in w && w.items.some((child) => child.id === place.focus)
  const name = label(w)
  const bare = inside || (tab && w.id !== place.focus)
  return (
    <section
      aria-label={name}
      hidden={!cell}
      className="face-tile"
      data-bare={bare || undefined}
      data-kind={w.kind}
      data-corner={corner || undefined}
      style={
        cell && {
          left: cell.x,
          top: cell.y,
          width: cell.width,
          height: cell.height,
          borderInlineStartWidth: cell.x ? 1 : 0,
          borderTopWidth: cell.y ? 1 : 0,
        }
      }
    >
      <header hidden={bare}>
        <Text as="h2" size="small" tone="muted" strong truncate title={name}>
          {name}
        </Text>
        <Controls w={w} place={place} />
      </header>
      <Safe>
        {"items" in w ? (
          <GroupBody group={w} place={place} />
        ) : (
          <Expression item={w} thread={place.thread} focused={place.focus === w.id} />
        )}
      </Safe>
    </section>
  )
}

/** The place of a source comes from the composition, and its size from what it holds. */
function held(w: Widget, readings: Readings): Widget {
  const item = (w: Item): Item => {
    const leaf = w.kind === "source" && readings[w.id]?.leaf
    return leaf ? ({ ...leaf, ...w, kind: leaf.kind } as Item) : w
  }
  return "items" in w ? { ...w, items: w.items.map(item) } : item(w)
}

function Grid({ widgets, place, only, parent }: { widgets: Widget[]; place: Place; only: string; parent?: Group }) {
  const [ref, box] = useBox()
  const key = remember(place.thread, "page " + (parent?.id ?? ""))
  const [anchor, setAnchor] = useState(() => sessionStorage.getItem(key))
  // Moving an iframe in the DOM reloads its document. Change its rectangle, keeping insertion order.
  const [order, setOrder] = useState(() => widgets.map((w) => w.id))
  const byId = new Map(widgets.map((w) => [w.id, w]))
  const known = new Set(order)
  const ids = order.filter((id) => byId.has(id)).concat(widgets.filter((w) => !known.has(w.id)).map((w) => w.id))
  if (ids.length !== order.length || ids.some((id, i) => id !== order[i])) setOrder(ids)
  const shown = only
    ? widgets.filter((w) => w.id === only || ("items" in w && w.items.some((c) => c.id === only)))
    : widgets
  const readings = useContext(Sources) ?? {}
  const sized = shown.map((w) => held(w, readings))
  let pages = fit(sized, box)
  if (pages.length > 1) pages = fit(sized, { ...box, height: Math.max(1, box.height - 32) })
  const page = Math.max(
    0,
    pages.findIndex((p) => p.has(anchor ?? ""))
  )
  const cells = pages[page]
  const choose = (n: number) => {
    const id = pages[n]?.keys().next().value
    if (id) {
      setAnchor(id)
      sessionStorage.setItem(key, id)
    }
  }
  // The avatar of the HUD rests in the lower left corner. Only the tile under it makes room, and a pager already does.
  const floor = Math.max(0, ...Array.from(cells?.values() ?? [], (c) => c.y + c.height))
  const tiles = ids.map((id) => {
    const cell = cells?.get(id)
    const corner = !parent && pages.length === 1 && cell?.x === 0 && cell.y + cell.height === floor
    return <Tile key={id} w={byId.get(id)!} place={place} cell={cell} tab={parent?.kind === "deck"} corner={!!corner} />
  })
  return (
    <div className="face-grid" ref={ref}>
      {parent ? (
        tiles
      ) : (
        <GridInfo.Provider
          value={{ ...box, cells: cells ?? new Map(), page, pages: pages.length, total: widgets.length }}
        >
          {tiles}
        </GridInfo.Provider>
      )}
      <Pager name={parent ? label(parent) : "canvas"} count={pages.length} page={page} choose={choose} />
    </div>
  )
}

function Board({ canvas, focus }: { canvas: Canvas; focus: string }) {
  const sources = members(canvas.widgets).filter((w) => w.kind === "source")
  const names = sources.map((w) => w.id).join(" ")
  const { data: readings } = useResource(
    async (): Promise<Readings> => {
      const read = async ({ id }: Widget) => {
        try {
          const raw = await voss.state(id, canvas.thread)
          return [id, raw === null ? {} : { leaf: readSource(raw, id) }] as const
        } catch (e) {
          return [id, { error: e instanceof Error ? e.message : String(e) }] as const
        }
      }
      return Object.fromEntries(await Promise.all(sources.map(read)))
    },
    canvas.thread + " " + names
  )
  const missing = focus && !members(canvas.widgets).some((w) => w.id === focus)
  const leave = () => update({ focus: canvas.focus ? "" : null })
  return (
    <div className="face-board">
      {missing && (
        <div className="face-empty">
          <Text>That widget is no longer here.</Text>
          <Button onClick={leave}>Return to canvas</Button>
        </div>
      )}
      {!canvas.widgets.length && !focus && <p className="face-empty">The canvas is empty.</p>}
      <Sources.Provider value={readings ?? undefined}>
        <Grid widgets={canvas.widgets} place={{ thread: canvas.thread, focus, leave }} only={focus} />
      </Sources.Provider>
    </div>
  )
}

function Face() {
  const frame = useFrame()
  const thread = field(frame, "thread")
  const read = useResource(
    validThread(thread) &&
      (async () => {
        const raw = await voss.state(composition, thread)
        return raw === null ? null : readCanvas(raw, thread)
      }),
    thread
  )
  const { data, error, waiting } = read
  const focus = frame.focus === undefined ? (data?.focus ?? "") : field(frame, "focus")
  const title = data?.title || "Thread"
  const message = !thread
    ? "Open a thread’s face from its conversation."
    : !validThread(thread)
      ? "Invalid thread."
      : waiting
        ? "Reading…"
        : data === null
          ? "No expression for this thread yet."
          : ""
  return (
    <Studio
      levels={[
        {
          keep: true,
          show: () => ({
            title,
            name: data?.title || (validThread(thread) ? "Thread " + thread.slice(0, 8) : "Face"),
            detail: data && "Rev. " + String(data.revision).padStart(2, "0"),
            reads: validThread(thread) ? read : undefined,
            work: (
              <Stage flush>
                {data ? (
                  <Board key={thread} canvas={data} focus={focus} />
                ) : (
                  !error && <p className="face-empty">{message}</p>
                )}
              </Stage>
            ),
          }),
        },
      ]}
    />
  )
}
mount(<Face />)
