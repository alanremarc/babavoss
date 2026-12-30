// Levels with a side
import { Pause, Play, Type } from "lucide-react"
import { useState } from "react"
import { Button, Divider, Levels, Row, Rows, Text, Toolbar, field, update, useFrame } from "voss"

const scenes = ["Harbor at dawn", "The rope", "Lake Circuit", "Night drive"]

export default function Film() {
  const scene = field(useFrame(), "scene")
  const [playing, setPlaying] = useState(false)
  return (
    <Levels
      id="project/studio/films"
      levels={[
        {
          show: () => ({
            title: "Harbor",
            side: (
              <Rows>
                {scenes.map((s) => (
                  <Row key={s} id={s} title={s} selected={s === scene} onOpen={() => update({ scene: s })} />
                ))}
              </Rows>
            ),
          }),
        },
        {
          fields: ["scene"],
          show: () => ({
            title: scene,
            fill: true,
            toolbar: (
              <Toolbar label="Playback">
                <Button
                  variant="ghost"
                  size="icon"
                  hint={playing ? "Pause" : "Play"}
                  onClick={() => setPlaying(!playing)}
                >
                  {playing ? <Pause /> : <Play />}
                </Button>
                <Divider />
                <Button variant="ghost" size="icon" hint="Subtitles" pressed>
                  <Type />
                </Button>
              </Toolbar>
            ),
            body: (
              <div
                style={{ flex: 1, display: "grid", placeItems: "center", borderRadius: 16, background: "var(--well)" }}
              >
                <Text tone="muted">{playing ? "Playing" : "Paused"}</Text>
              </div>
            ),
          }),
        },
      ]}
    />
  )
}
