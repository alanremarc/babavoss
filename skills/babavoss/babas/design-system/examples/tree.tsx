// Tree in use
import { Copy, FileSearch } from "lucide-react"
import { useState } from "react"
import { Tree, copy, fileTree } from "voss"

const files = [
  { path: "scenes/harbor/dawn.md", lines: 12 },
  { path: "scenes/harbor/dawn.png", lines: 0 },
  { path: "scenes/lake/night.md", lines: 48 },
  { path: "cut.ts", lines: 160 },
  { path: "music.json", lines: 9 },
]
const items = fileTree(files, (file) => ({ value: file.lines || undefined }))

export default function Files() {
  const [file, setFile] = useState("scenes/harbor/dawn.md")
  return (
    <Tree
      id="film-files"
      label="Files"
      title="5 files"
      items={items}
      selected={file}
      onSelect={setFile}
      menu={(path) => [
        { label: "Copy the path", icon: Copy, run: () => void copy(path) },
        { label: "Who uses it", icon: FileSearch },
      ]}
    />
  )
}
