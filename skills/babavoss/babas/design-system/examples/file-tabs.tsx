// FileTabs in use
import { useState } from "react"
import { FileTabs } from "voss"

const files = [
  { id: "cut.ts", title: "cut.ts", kept: true },
  { id: "harbor/index.ts", title: "index.ts", detail: "harbor", kept: true },
  { id: "notes.md", title: "notes.md" },
]

export default function Open() {
  const [tabs, setTabs] = useState(files)
  const [selected, select] = useState("cut.ts")
  return (
    <FileTabs
      tabs={tabs}
      selected={selected}
      onSelect={select}
      onKeep={(id) => setTabs(tabs.map((t) => (t.id === id ? { ...t, kept: true } : t)))}
      onClose={(ids) => setTabs(tabs.filter((t) => !ids.includes(t.id)))}
    />
  )
}
