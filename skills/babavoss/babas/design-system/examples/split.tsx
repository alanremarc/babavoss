// Split in use
import { useState } from "react"
import { WrapText } from "lucide-react"
import {
  Button,
  Outline,
  SearchField,
  Source,
  Split,
  Stage,
  Toolbar,
  Tree,
  field,
  fileTree,
  update,
  useFrame,
} from "voss"

const files: Record<string, string> = {
  "scenes/harbor.ts": 'export const harbor = { light: "dawn", takes: 3 }\n',
  "scenes/lake.ts": 'export const lake = { light: "noon", takes: 1 }\n',
  "cut.ts": 'import { harbor } from "./scenes/harbor.ts"\n\nexport const cut = [harbor, harbor]\n',
}

export default function Files() {
  const path = field(useFrame(), "file")
  const [find, setFind] = useState("")
  const [wrap, setWrap] = useState(false)
  const found = Object.keys(files).filter((path) => path.includes(find))
  return (
    <Split
      id="project/studio/files"
      levels={[
        {
          show: () => ({
            title: "Harbor",
            side: (
              <Outline top={<SearchField search={find} onSearch={setFind} placeholder="Find a file" />}>
                <Tree
                  id="split-files"
                  label="Files"
                  open
                  items={fileTree(found.map((path) => ({ path })))}
                  selected={path}
                  onSelect={(file) => update({ file })}
                  empty="No file has this name"
                />
              </Outline>
            ),
          }),
        },
        {
          fields: ["file"],
          show: () => ({
            title: path.split("/").at(-1)!,
            detail: path.split("/").slice(0, -1).join("/"),
            toolbar: (
              <Toolbar label="The file">
                <Button icon={WrapText} pressed={wrap} onClick={() => setWrap(!wrap)}>
                  Wrap long lines
                </Button>
              </Toolbar>
            ),
            work: files[path] && (
              <Stage flush>
                <Source path={path} wrap={wrap}>
                  {files[path]}
                </Source>
              </Stage>
            ),
          }),
        },
      ]}
    />
  )
}
