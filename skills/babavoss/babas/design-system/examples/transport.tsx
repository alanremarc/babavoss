// Transport in use
import { useState } from "react"
import { Pause, Play } from "lucide-react"
import { Button, Timeline, Transport } from "voss"

const parts = [
  { id: "wide", title: "The harbor, wide", length: 8 },
  { id: "rope", title: "Hands on the rope", length: 6 },
  { id: "boat", title: "The boat turns", length: 14, mark: { tone: "warning", label: "Sound is missing" } as const },
  { id: "face", title: "Mira looks up", length: 9 },
]

export default function Player() {
  const [at, setAt] = useState(11)
  const [playing, setPlaying] = useState(false)
  return (
    <Transport>
      <Button icon={playing ? Pause : Play} onClick={() => setPlaying(!playing)}>
        {playing ? "Pause" : "Play"}
      </Button>
      <Timeline label="Shots" parts={parts} at={at} selected="rope" onSeek={(_, at) => setAt(at)} />
      <span>{`0:${String(Math.floor(at)).padStart(2, "0")} / 0:37`}</span>
    </Transport>
  )
}
