// Stage in use
import { useState } from "react"
import { Preview, Stage } from "voss"
import { picture, shots } from "./studio-film.ts"

export default function Shot() {
  const [at, setAt] = useState(1)
  const shot = shots[at]!
  return (
    <Stage>
      <Preview
        label={shot.title}
        url={picture(shot)}
        zoom
        onStep={(by) => setAt((at + by + shots.length) % shots.length)}
      />
    </Stage>
  )
}
