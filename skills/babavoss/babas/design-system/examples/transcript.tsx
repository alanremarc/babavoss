// Transcript in use
import { useState } from "react"
import { Row, Rows, Transcript } from "voss"
import { lines } from "./studio-film.ts"

export default function Lines() {
  const [now, setNow] = useState("l2")
  return (
    <Transcript title="Harbor at dawn">
      <Rows>
        {lines.map((l) => (
          <Row key={l.id} id={l.id} title={l.text} value={l.at} selected={l.id === now} onOpen={() => setNow(l.id)} />
        ))}
      </Rows>
    </Transcript>
  )
}
