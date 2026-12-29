// Screen in use
import { useState } from "react"
import { Facts, Row, Rows, Screen } from "voss"

export default function Films() {
  const [film, setFilm] = useState("")
  if (film)
    return (
      <Screen id="project/studio/films" place={film} title={film} back={{ label: "Films", onClick: () => setFilm("") }}>
        <Facts rows={{ Director: "Mira Lund", Length: "94 min" }} />
      </Screen>
    )
  return (
    <Screen id="project/studio/films" place="films" title="Films" detail="2 in the edit">
      <Rows>
        <Row id="harbor" title="Harbor" value="Picture lock" onOpen={() => setFilm("Harbor")} />
        <Row id="ridge" title="North Ridge" value="Rough cut" onOpen={() => setFilm("North Ridge")} />
      </Rows>
    </Screen>
  )
}
