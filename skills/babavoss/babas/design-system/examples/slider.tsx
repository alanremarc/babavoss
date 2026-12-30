// Slider in use
import { useState } from "react"
import { Slider } from "voss"

export default function Volume() {
  const [volume, setVolume] = useState(0.8)
  return (
    <Slider
      label="Volume"
      max={1}
      step={0.05}
      format={(v) => Math.round(v * 100) + "%"}
      value={volume}
      onChange={setVolume}
    />
  )
}
