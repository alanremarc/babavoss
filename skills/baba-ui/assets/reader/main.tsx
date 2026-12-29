// Browse a field guide and reopen a section by its stable identifier.
import { useLayoutEffect, useRef } from "react"
import { Button, Collection, JumpList, Reader, field, mount, update, useDescription, useFrame } from "@voss/baba"

const walks = [
  {
    id: "ridge",
    title: "North ridge",
    meta: "6 km",
    sections: [
      { id: "route", title: "Route", text: "Follow the blue markers from the station to the stone shelter." },
      { id: "pack", title: "Packing list", text: "Bring a windbreaker for the exposed ridge." },
    ],
  },
  {
    id: "lake",
    title: "Lake circuit",
    meta: "3 km",
    sections: [
      { id: "route", title: "Route", text: "Take the boardwalk from the jetty to the bird hide." },
      { id: "season", title: "Best season", text: "Visit in spring for the first nesting grebes." },
    ],
  },
]

function Guide() {
  const frame = useFrame()
  const id = field(frame, "walk")
  const section = field(frame, "section")
  const walk = id ? walks.find((item) => item.id === id) : walks[0]
  const passage = walk?.sections.find((item) => item.id === section)
  const pane = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const current = pane.current!
    current.scrollTop = 0
    current.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" })
  }, [walk, section])
  useDescription(frame, { title: passage?.title ?? walk?.title ?? "Field guide" })
  return (
    <Reader
      navigationLabel="Walks"
      navigation={(close) => (
        <Collection
          fill
          id="walks"
          title="Walks"
          items={walks}
          selected={walk?.id}
          onSelect={(walk) => {
            close()
            update({ walk, section: null })
          }}
        />
      )}
      toolbar={<span className="flex-1 truncate font-medium">Field guide</span>}
      outline={
        walk &&
        ((close) => (
          <div className="pane">
            <JumpList
              id="sections"
              title="On this page"
              items={walk.sections}
              current={section}
              onSelect={(section) => {
                close()
                update({ walk: walk.id, section })
              }}
            />
          </div>
        ))
      }
    >
      <div ref={pane} className="pane flex-1">
        <article className="mx-auto max-w-[680px] px-5 pt-10 pb-24">
          <h1 className="text-2xl font-semibold">{walk?.title ?? "Walk unavailable"}</h1>
          {(!walk || (section && !passage)) && (
            <div role="status">
              {walk && <p className="mt-4">Section unavailable</p>}
              <Button className="mt-4" variant="outline" onClick={() => update({ walk: null, section: null })}>
                Return to the guide
              </Button>
            </div>
          )}
          {walk?.sections.map((item) => (
            <section
              key={item.id}
              aria-current={item === passage ? "location" : undefined}
              className="mt-8 scroll-m-6 aria-[current=location]:text-selection"
            >
              <h2 className="text-lg font-medium">{item.title}</h2>
              <p className="mt-2 text-[14px] leading-6 text-foreground">{item.text}</p>
            </section>
          ))}
        </article>
      </div>
    </Reader>
  )
}
mount(<Guide />)
