// Select in use, for words, for things with a look of their own, and where a new one can be made
import { useState } from "react"
import { Inline, Select } from "voss"
import { picture, shots } from "./studio-film.ts"

export default function Format() {
  const [format, setFormat] = useState("prores")
  const [shot, setShot] = useState("rope")
  const [track, setTrack] = useState("voice")
  const [tracks, setTracks] = useState([
    { value: "", label: "None" },
    { value: "voice", label: "Voice", color: "oklch(0.72 0.15 60)" },
    { value: "music", label: "Music", color: "oklch(0.7 0.14 250)" },
  ])
  return (
    <Inline>
      <Select
        label="Format"
        value={format}
        options={[
          { value: "prores", label: "ProRes 422" },
          { value: "h265", label: "H.265" },
          { value: "dnx", label: "DNxHR" },
        ]}
        onChange={setFormat}
      />
      <Select
        label="Shot"
        value={shot}
        options={shots.map((s) => ({ value: s.id, label: s.title, picture: picture(s) }))}
        onChange={setShot}
      />
      <Select
        label="Track"
        value={track}
        options={tracks}
        onChange={setTrack}
        onCreate={(name) => {
          setTracks([...tracks, { value: name, label: name, color: "oklch(0.7 0.14 150)" }])
          setTrack(name)
        }}
      />
    </Inline>
  )
}
