// Rows in use
import { useState } from "react"
import { Row, Rows, Stack, Text } from "voss"
import { picture, shots } from "./studio-film.ts"

const films = ["Harbor", "North Ridge", "Lake Circuit"]

export default function Films() {
  const [all, setAll] = useState(false)
  const [still, setStill] = useState("rope")
  const [day, setDay] = useState("3")
  const shown = all ? films : films.slice(0, 2)
  return (
    <Stack>
      <Rows title="In the edit" more={films.length - shown.length} onMore={() => setAll(true)}>
        {shown.map((title) => (
          <Row key={title} id={title} title={title} value="Today" onOpen={() => {}} />
        ))}
      </Rows>
      <Rows title="Days">
        {["3", "2"].map((n) => (
          <Row
            key={n}
            id={n}
            title={`Harbor, day ${n}`}
            value="8 takes"
            open={n === day}
            onOpen={() => setDay(n === day ? "" : n)}
          >
            <Text>The pier shots work. The tide was high at 9:40.</Text>
          </Row>
        ))}
      </Rows>
      <Rows title="Stills" pictures={16 / 9}>
        {shots.map((s) => (
          <Row
            key={s.id}
            id={s.id}
            title={s.title}
            picture={picture(s)}
            mark={s.missing ? { tone: "busy", label: "Is being drawn" } : undefined}
            selected={s.id === still}
            onOpen={() => setStill(s.id)}
          />
        ))}
      </Rows>
    </Stack>
  )
}
