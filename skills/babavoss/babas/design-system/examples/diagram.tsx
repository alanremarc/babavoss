// Diagram in use
import { Diagram } from "voss"

const path = `flowchart LR
  ask([Ask]) --> shoot[Shoot a take]:::done
  shoot --> cut[Cut]:::now
  cut --> check{Holds up?}
  check -- yes --> publish[Publish]:::ahead
  check -- no --> shoot`

export default function Path() {
  return <Diagram label="From an idea to a published lesson">{path}</Diagram>
}
