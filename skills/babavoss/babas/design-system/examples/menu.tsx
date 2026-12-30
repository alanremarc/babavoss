// Menu in use
import { Copy, Languages, Trash2 } from "lucide-react"
import { useState } from "react"
import { Menu } from "voss"

export default function Scene() {
  const [language, setLanguage] = useState("Spanish")
  return (
    <Menu
      label="Scene"
      align="start"
      actions={[
        { label: "Duplicate", icon: Copy, shortcut: "d" },
        {
          label: "Subtitles",
          icon: Languages,
          items: ["Spanish", "Ukrainian"].map((l) => ({
            label: l,
            checked: l === language,
            run: () => setLanguage(l),
          })),
        },
        { label: "Remove", icon: Trash2, danger: true, divider: true },
      ]}
    />
  )
}
