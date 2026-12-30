// Notice and notify in use
import { useState } from "react"
import { Button, Inline, Notice, notify } from "voss"

export default function Export() {
  const [running, setRunning] = useState(false)
  const [marks, setMarks] = useState(3)
  return (
    <Inline>
      <Button variant="outline" onClick={() => setRunning(true)}>
        Export
      </Button>
      <Button
        variant="outline"
        disabled={!marks && "There are no marks"}
        onClick={() => {
          setMarks(0)
          notify({ text: marks + " marks cleared", undo: () => setMarks(marks) })
        }}
      >
        Clear {marks} marks
      </Button>
      {running && (
        <Notice
          tone="busy"
          text="Exporting the film"
          note="14 s"
          share={0.4}
          actions={[{ label: "Stop", run: () => setRunning(false) }]}
        />
      )}
      {running && <Notice tone="warning" text="Reel 3 has no sound" />}
    </Inline>
  )
}
