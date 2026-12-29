// Rows in use
import { useState } from "react"
import { Row, Rows } from "voss"

const films = ["Harbor", "North Ridge", "Lake Circuit"]

export default function Films() {
  const [all, setAll] = useState(false)
  const shown = all ? films : films.slice(0, 2)
  return (
    <Rows title="In the edit" more={films.length - shown.length} onMore={() => setAll(true)}>
      {shown.map((title) => (
        <Row key={title} id={title} title={title} value="Today" onOpen={() => {}} />
      ))}
    </Rows>
  )
}
