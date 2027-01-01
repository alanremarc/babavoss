// Split in use
import { useState } from "react"
import { Copy, LayoutDashboard, Link, WrapText } from "lucide-react"
import {
  Action,
  Button,
  Divider,
  Document,
  Facts,
  Outline,
  SearchField,
  Section,
  Segmented,
  Source,
  Split,
  Stage,
  Toolbar,
  Tree,
  copy,
  field,
  fileTree,
  update,
  useFrame,
} from "voss"
import type { MenuAction } from "voss"

const files: Record<string, string> = {
  "scenes/harbor.ts": 'export const harbor = { light: "dawn", takes: 3 }\n',
  "scenes/lake.ts": 'export const lake = { light: "noon", takes: 1 }\n',
  "cut.ts": 'import { harbor } from "./scenes/harbor.ts"\n\nexport const cut = [harbor, harbor]\n',
}

/** One list for the row, the bar over the side and the header of the file. What is no file has none. */
const actionsOf = (path: string): MenuAction[] =>
  files[path] === undefined
    ? []
    : [
        { label: "Copy the text", icon: Copy, run: () => copy(files[path]!) },
        { label: "Copy the path", icon: Link, run: () => copy(path) },
      ]

export default function Files() {
  const path = field(useFrame(), "file")
  const [find, setFind] = useState("")
  const [wrap, setWrap] = useState(false)
  const [view, setView] = useState("code")
  const found = Object.keys(files).filter((path) => path.includes(find))
  return (
    <Split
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
                  items={[
                    { id: "overview", title: "Overview", icon: LayoutDashboard },
                    ...fileTree(found.map((path) => ({ path }))),
                  ]}
                  selected={path || "overview"}
                  onSelect={(id) => update(id === "overview" ? { view: id, file: null } : { file: id, view: null })}
                  menu={actionsOf}
                  empty="No file has this name"
                />
              </Outline>
            ),
          }),
        },
        {
          fields: ["view"],
          home: true,
          show: () => ({
            title: "Overview",
            work: (
              <Document>
                <Section>
                  <Facts rows={{ Files: Object.keys(files).length, Scenes: 2 }} />
                </Section>
              </Document>
            ),
          }),
        },
        {
          fields: ["file"],
          show: () => ({
            title: path.split("/").at(-1)!,
            detail: path.split("/").slice(0, -1).join("/"),
            // In a narrow place the toolbar and the actions fold behind three dots.
            actions: files[path] && <Action {...actionsOf(path)[0]!} />,
            toolbar: (
              <Toolbar label="The file">
                <Segmented
                  label="View of the file"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "code", label: "Code" },
                    { value: "facts", label: "Facts" },
                  ]}
                />
                <Divider />
                <Button icon={WrapText} pressed={wrap} onClick={() => setWrap(!wrap)}>
                  Wrap long lines
                </Button>
              </Toolbar>
            ),
            work:
              files[path] &&
              (view === "facts" ? (
                <Document>
                  <Section>
                    <Facts rows={{ Lines: files[path].trim().split("\n").length, Characters: files[path].length }} />
                  </Section>
                </Document>
              ) : (
                <Stage flush>
                  <Source path={path} wrap={wrap}>
                    {files[path]}
                  </Source>
                </Stage>
              )),
          }),
        },
      ]}
    />
  )
}
