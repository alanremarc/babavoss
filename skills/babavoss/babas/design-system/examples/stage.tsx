// Stage in use
import { Preview, Stage } from "voss"
import { picture, shots } from "./studio-film.ts"

export default function Shot() {
  return (
    <Stage>
      <Preview label={shots[1]!.title} url={picture(shots[1]!)} />
    </Stage>
  )
}
