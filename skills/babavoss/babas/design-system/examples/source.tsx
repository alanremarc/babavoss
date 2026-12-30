// Source in use
import { useState } from "react"
import { Source } from "voss"

const text = `// Cuts a film to a length.
export function cut(film: Film, minutes: number) {
  if (film.locked) throw Error("A locked film cannot be cut")
  /* The end stays, because
     the last scene explains the first. */
  return { ...film, scenes: fit(film.scenes, minutes * 60) }
}`

export default function File() {
  const [line, setLine] = useState(3)
  return (
    <Source
      path="cut.ts"
      children={text}
      find
      mark={[line, line]}
      onLine={setLine}
      notes={[{ lines: [4, 5], text: "Mira decided this after the first screening." }]}
    />
  )
}
