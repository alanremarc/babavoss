// Browse a field guide and reopen a section by its stable identifier.
import { useLayoutEffect, useRef } from "react"
import {
  Button,
  Collection,
  JumpList,
  Prose,
  Reader,
  Scroll,
  Stack,
  Text,
  field,
  mount,
  update,
  useDescription,
  useFrame,
} from "voss"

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
      toolbar={<Text strong>Field guide</Text>}
      outline={
        walk &&
        ((close) => (
          <Scroll>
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
          </Scroll>
        ))
      }
    >
      <Scroll ref={pane}>
        <Prose>
          <h1>{walk?.title ?? "Walk unavailable"}</h1>
          {(!walk || (section && !passage)) && (
            <Stack align="start">
              {walk && <Text role="status">Section unavailable</Text>}
              <Button variant="outline" onClick={() => update({ walk: null, section: null })}>
                Return to the guide
              </Button>
            </Stack>
          )}
          {walk?.sections.map((item) => (
            <section
              key={item.id}
              aria-current={item === passage ? "location" : undefined}
              style={{ color: item === passage ? "var(--selection)" : undefined, scrollMargin: 24 }}
            >
              <h2>{item.title}</h2>
              <p>{item.text}</p>
            </section>
          ))}
        </Prose>
      </Scroll>
    </Reader>
  )
}
mount(<Guide />)
