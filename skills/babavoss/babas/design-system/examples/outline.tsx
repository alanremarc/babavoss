// Outline in use
import { useState } from "react"
import { Film } from "lucide-react"
import { Outline, SearchField, Tree } from "voss"

const items = [
  { id: "one", title: "First act", value: 2, items: ["Harbor at dawn", "The rope"].map(scene) },
  { id: "two", title: "Second act", value: 1, items: ["Night drive"].map(scene) },
]
function scene(title: string) {
  return { id: title, title, icon: Film }
}

export default function Scenes() {
  const [open, setOpen] = useState("The rope")
  const [find, setFind] = useState("")
  return (
    <Outline top={<SearchField search={find} onSearch={setFind} placeholder="Find a scene" />}>
      <Tree id="outline" label="Scenes" open items={items} selected={open} onSelect={setOpen} />
    </Outline>
  )
}
