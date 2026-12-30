// Menu in use
import { Captions, Copy, Languages, Trash2 } from "lucide-react"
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
        {
          label: "Transcribe",
          icon: Captions,
          // A baba takes it from the tool: `tools.scenes.transcribe.consequence`.
          consequence: { costs: "The provider charges by the length of the scene." },
          confirm: { detail: "The provider charges by the length of the scene, here $0.40." },
          run: () => {},
        },
        {
          label: "Remove",
          icon: Trash2,
          divider: true,
          consequence: { destroys: "The scene and its takes are deleted." },
          run: () => {},
        },
      ]}
    />
  )
}
