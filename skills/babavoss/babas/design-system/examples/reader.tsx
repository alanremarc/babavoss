// Reader in use
import { useState } from "react"
import { Collection, JumpList, Prose, Reader, Scroll, Text } from "voss"

const scenes = [
  { id: "1", title: "The pier", text: "Fog. A boat without lights." },
  { id: "2", title: "The office", text: "Jon finds the second ledger." },
]

export default function Script() {
  const [id, setId] = useState("1")
  const scene = scenes.find((s) => s.id === id)!
  return (
    <Reader
      navigationLabel="Scenes"
      navigation={(close) => (
        <Collection
          id="scenes"
          items={scenes}
          selected={id}
          onSelect={(next) => {
            close()
            setId(next)
          }}
        />
      )}
      toolbar={<Text strong>Harbor</Text>}
      outline={() => (
        <JumpList id="parts" title="In this scene" items={[{ id: "a", title: "Action" }]} onSelect={() => {}} />
      )}
    >
      <Scroll>
        <Prose>
          <h1>{scene.title}</h1>
          <p>{scene.text}</p>
        </Prose>
      </Scroll>
    </Reader>
  )
}
