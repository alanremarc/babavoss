// Browse a field guide and reopen a section by its stable identifier.
import { useLayoutEffect, useRef } from "react"
import { Button, Custom, Outline, Prose, Scroll, Split, Stack, Text, Tree, field, mount, update, useFrame } from "voss"

const walks = [
  {
    id: "ridge",
    title: "North ridge",
    length: "6 km",
    sections: [
      { id: "route", title: "Route", text: "Follow the blue markers from the station to the stone shelter." },
      { id: "pack", title: "Packing list", text: "Bring a windbreaker for the exposed ridge." },
    ],
  },
  {
    id: "lake",
    title: "Lake circuit",
    length: "3 km",
    sections: [
      { id: "route", title: "Route", text: "Take the boardwalk from the jetty to the bird hide." },
      { id: "season", title: "Best season", text: "Visit in spring for the first nesting grebes." },
    ],
  },
]
type Walk = (typeof walks)[number]
/** The parts of a document stand under it, so the side is its outline too. */
const items = walks.map((walk) => ({
  id: walk.id,
  title: walk.title,
  value: walk.length,
  place: true,
  items: walk.sections.map((section) => ({ id: walk.id + "/" + section.id, title: section.title })),
}))

function Guide() {
  const frame = useFrame()
  const id = field(frame, "walk")
  const section = field(frame, "section")
  // Where there is room, the first one stands there until another is chosen.
  const walk = id ? walks.find((item) => item.id === id) : walks[0]
  const passage = walk?.sections.find((item) => item.id === section)
  return (
    <Split
      levels={[
        {
          show: () => ({
            title: "Field guide",
            side: (
              <Outline>
                <Tree
                  id="walks"
                  label="Walks"
                  items={items}
                  selected={id && [id, section].filter(Boolean).join("/")}
                  onSelect={(chosen) => {
                    const [walk, section] = chosen.split("/")
                    update({ walk: walk!, section: section ?? null })
                  }}
                />
              </Outline>
            ),
          }),
        },
        {
          fields: ["walk"],
          leave: { section: null },
          home: true,
          show: () => ({
            title: walk?.title ?? "Walk unavailable",
            name: passage?.title,
            detail: walk?.length,
            work: <Custom>{walk && <Reading walk={walk} section={section} />}</Custom>,
          }),
        },
      ]}
    />
  )
}

function Reading({ walk, section }: { walk: Walk; section: string }) {
  const pane = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    pane.current!.scrollTop = 0
    pane.current!.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" })
  }, [walk, section])
  return (
    <Scroll ref={pane}>
      <Prose>
        {section && !walk.sections.some((item) => item.id === section) && (
          <Stack align="start">
            <Text role="status">Section unavailable</Text>
            <Button variant="outline" onClick={() => update({ section: null })}>
              Show the whole walk
            </Button>
          </Stack>
        )}
        {walk.sections.map((item) => (
          <section
            key={item.id}
            aria-current={item.id === section ? "location" : undefined}
            style={{ color: item.id === section ? "var(--selection)" : undefined, scrollMargin: 24 }}
          >
            <h2>{item.title}</h2>
            <p>{item.text}</p>
          </section>
        ))}
      </Prose>
    </Scroll>
  )
}
mount(<Guide />)
