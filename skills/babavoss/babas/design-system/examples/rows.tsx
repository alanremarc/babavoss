// Rows in use
import { useState } from "react"
import { Row, Rows, Stack } from "voss"
import { picture, shots } from "./studio-film.ts"

const films = ["Harbor", "North Ridge", "Lake Circuit"]

export default function Films() {
  const [all, setAll] = useState(false)
  const [still, setStill] = useState("rope")
  const shown = all ? films : films.slice(0, 2)
  return (
    <Stack>
      <Rows title="In the edit" more={films.length - shown.length} onMore={() => setAll(true)}>
        {shown.map((title) => (
          <Row key={title} id={title} title={title} value="Today" onOpen={() => {}} />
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
