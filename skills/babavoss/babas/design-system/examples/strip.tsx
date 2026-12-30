// Strip in use
import { useState } from "react"
import { Play } from "lucide-react"
import { Button, Row, Rows, Strip, Timeline } from "voss"
import { picture, shots } from "./studio-film.ts"

export default function Shots() {
  const [now, setNow] = useState("rope")
  return (
    <Strip
      ratio={16 / 9}
      time={<Timeline label="Time" parts={shots.map((s) => ({ ...s, length: s.sun }))} at={95} onSeek={setNow} />}
      start={<Button icon={Play}>Play</Button>}
      end="0:42"
    >
      <Rows>
        {shots.map((s, i) => (
          <Row
            key={s.id}
            id={s.id}
            title={s.title}
            picture={picture(s)}
            value={i + 1}
            mark={s.missing ? { tone: "warning", label: s.missing } : undefined}
            selected={s.id === now}
            onOpen={() => setNow(s.id)}
          />
        ))}
      </Rows>
    </Strip>
  )
}
