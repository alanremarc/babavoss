// Segmented in use
import { Captions, ListChecks, Play } from "lucide-react"
import { useState } from "react"
import { Inline, Segmented } from "voss"

export default function Scene() {
  const [part, setPart] = useState("play")
  const [view, setView] = useState("read")
  const [where, setWhere] = useState("staging")
  return (
    <Inline gap="md">
      <Segmented
        label="Display"
        value={view}
        options={[
          { value: "read", label: "Read" },
          { value: "source", label: "Source" },
        ]}
        onChange={setView}
      />
      <Segmented
        label="Scene"
        icons
        value={part}
        options={[
          { value: "play", label: "Play", icon: Play },
          { value: "checks", label: "Checks", icon: ListChecks, tone: "danger", note: "1 fails" },
          { value: "captions", label: "Captions", icon: Captions },
        ]}
        onChange={setPart}
      />
      <Segmented
        label="Where jobs run"
        value={where}
        options={[
          { value: "staging", label: "Staging" },
          { value: "production", label: "Production" },
        ]}
        onChange={setWhere}
        confirm={(next) =>
          next === "production" ? { title: "Use Production?", detail: "Every job is then real." } : undefined
        }
      />
    </Inline>
  )
}
