// Column in use
import { Column, Document, Facts, List, Row, Rows, field, update, useFrame } from "voss"

const films = [
  { id: "harbor", title: "Harbor", director: "Mira Lund", state: "Picture lock" },
  { id: "ridge", title: "North Ridge", director: "Jon Aas", state: "Rough cut" },
]

export default function Films() {
  const film = films.find((f) => f.id === field(useFrame(), "film"))
  return (
    <Column
      id="project/studio/films"
      levels={[
        {
          show: () => ({
            title: "Films",
            work: (
              <List>
                <Rows>
                  {films.map((f) => (
                    <Row key={f.id} id={f.id} title={f.title} value={f.state} onOpen={() => update({ film: f.id })} />
                  ))}
                </Rows>
              </List>
            ),
          }),
        },
        {
          fields: ["film"],
          show: () => ({
            title: film?.title ?? "Film",
            detail: film ? film.state : "No longer here",
            work: film && (
              <Document>
                <Facts rows={{ Director: film.director }} />
              </Document>
            ),
          }),
        },
      ]}
    />
  )
}
