// Tree in use
import { Book, BookOpen, Copy, FileSearch } from "lucide-react"
import { useState } from "react"
import { Stack, Tree, copy, fileTree } from "voss"
import type { FoldIcon } from "voss"

const files = [
  { path: "scenes/harbor/dawn.md", lines: 12 },
  { path: "scenes/harbor/dawn.png", lines: 0 },
  { path: "scenes/lake/night.md", lines: 48 },
  { path: "cut.ts", lines: 160 },
  { path: "music.json", lines: 9 },
]
const items = fileTree(files, (file) => ({ value: file.lines || undefined }))

// The closed book shrinks away while the open one turns in. Without `motion` they change at once.
const book: FoldIcon = {
  closed: Book,
  open: BookOpen,
  motion: { duration: 200, enter: { opacity: 0, rotate: -30 }, exit: { opacity: 0, scale: 0.7 } },
}
const script = [
  { id: "one", title: "First act", icon: book, items: [{ id: "one/rope", title: "The rope" }] },
  // Without an icon it shows a caret.
  { id: "two", title: "Second act", items: [{ id: "two/drive", title: "The drive" }] },
]

export default function Files() {
  const [file, setFile] = useState("scenes/harbor/dawn.md")
  const [scene, setScene] = useState("")
  return (
    <Stack>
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
      <Tree id="film-script" label="Script" title="Script" items={script} selected={scene} onSelect={setScene} />
    </Stack>
  )
}
