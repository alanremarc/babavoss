// Action in use
import { Action, Inline } from "voss"

const wait = () => new Promise((done) => setTimeout(done, 200))

export default function Cut() {
  return (
    <Inline>
      <Action
        variant="outline"
        run={async () => {
          await wait()
          throw Error("A locked film cannot be cut")
        }}
      >
        Cut
      </Action>
      <Action run={wait} confirm={{ title: "Send the film?", detail: "The festival gets it at once." }}>
        Send
      </Action>
      <Action
        variant="outline"
        accept="audio/*"
        run={async (file) => {
          await wait()
          throw Error(`${file.name} is no music`)
        }}
      >
        Add music
      </Action>
    </Inline>
  )
}
