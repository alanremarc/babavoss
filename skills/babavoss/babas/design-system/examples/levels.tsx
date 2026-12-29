// Levels in use
import { Facts, Levels, Row, Rows, field, update, useFrame } from "voss"

const films = [
  { id: "harbor", title: "Harbor", director: "Mira Lund", state: "Picture lock" },
  { id: "ridge", title: "North Ridge", director: "Jon Aas", state: "Rough cut" },
]

export default function Films() {
  const frame = useFrame()
  const film = films.find((f) => f.id === field(frame, "film"))
  return (
    <Levels
      id="project/studio/films"
      levels={[
        {
          show: () => ({
            title: "Films",
            body: (
              <Rows>
                {films.map((f) => (
                  <Row key={f.id} id={f.id} title={f.title} value={f.state} onOpen={() => update({ film: f.id })} />
                ))}
              </Rows>
            ),
          }),
        },
        {
          fields: ["film"],
          show: () => ({
            title: film?.title ?? "Film",
            detail: film ? film.state : "No longer here",
            body: film && <Facts rows={{ Director: film.director }} />,
          }),
        },
      ]}
    />
  )
}
