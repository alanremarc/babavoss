// Toolbar in use
import { Eye, RotateCcw, Volume2 } from "lucide-react"
import { useState } from "react"
import { Button, Divider, Menu, Select, Toolbar } from "voss"

export default function Playback() {
  const [sound, setSound] = useState(true)
  const [device, setDevice] = useState("phone")
  return (
    <Toolbar label="Playback">
      <Select
        quiet
        label="Device"
        value={device}
        onChange={setDevice}
        options={[
          { value: "phone", label: "Phone" },
          { value: "tablet", label: "Tablet" },
        ]}
      />
      <Divider />
      <Button variant="ghost" size="icon" hint="Sound" shortcut="M" pressed={sound} onClick={() => setSound(!sound)}>
        <Volume2 />
      </Button>
      <Button variant="ghost" size="icon" hint="Start again">
        <RotateCcw />
      </Button>
      <Divider grow />
      <Menu label="More" actions={[{ label: "Show the grid", icon: Eye }]} />
    </Toolbar>
  )
}
