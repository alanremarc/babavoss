// Find instructions, follow skill references and address precise source passages.
import type skill from "../../tools/index.ts"
import { useMemo, useState } from "react"
import { List } from "lucide-react"
import {
  Button,
  client,
  Custom,
  field,
  JumpList,
  mount,
  notify,
  Outline,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Scroll,
  SearchField,
  Segmented,
  Split,
  Stack,
  Text,
  update,
  useFrame,
  useResource,
  voss,
} from "voss"
import { documentIndex, library } from "./document.ts"
import type { SkillBaba } from "./navigation.tsx"
import { Narrowed, Navigation } from "./navigation.tsx"
import { Paper } from "./paper.tsx"
import "./promptware.css"

const tools = client<typeof skill>()

const empty: Record<string, string> = {}

function Promptware() {
  const frame = useFrame()
  const read = useResource(() => tools.promptware.files())
  const files = read.data ?? empty
  const apps = useResource(() => tools.promptware.babas())
  function launch(baba: SkillBaba) {
    void voss.open(baba.path).catch(() => notify({ text: baba.title + " unavailable", tone: "danger" }))
  }
  const type = field(frame, "type"),
    q = field(frame, "q"),
    requested = field(frame, "file"),
    line = field(frame, "line"),
    mode = field(frame, "mode")
  const search = q.toLowerCase()
  const index = useMemo(() => library(files), [files])
  const visible = useMemo(
    () => index.filter((entry) => (!type || entry.type === type) && entry.text.includes(search)),
    [index, type, search]
  )
  const path = requested || visible.find((doc) => doc.path === "AGENTS.md")?.path || visible[0]?.path || ""
  const active = visible.find((doc) => doc.path === path)
  const body = active ? files[path] : undefined
  const lines = useMemo(() => body?.split("\n") ?? [], [body])
  const doc = useMemo(() => documentIndex(body ?? ""), [body])
  const [contents, setContents] = useState(false)
  const number = Number(line)
  const selected = Number.isInteger(number) && number > 0 && number <= lines.length
  const source = mode === "source" || (mode !== "read" && !!(line || q))
  const [section, setSection] = useState("")
  const name = requested || line ? path + (line ? " · " + line : "") : q ? "Search · " + q : "Promptware"
  function jump(next: string) {
    if (line === next) {
      document.querySelector("#source :is(.passage, .active)")?.scrollIntoView({ block: "center" })
      return
    }
    update({ file: path, line: next, mode: source ? null : "read" })
  }
  const reset = () => update({ file: null, q: null, type: null, line: null, mode: null })
  const contentsButton = (
    <Popover open={contents} onOpenChange={setContents}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" hint="Contents">
          <List />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={10} aria-label="Contents" className="contents-panel">
        <Segmented
          label="Display"
          value={source ? "source" : "read"}
          options={[
            { value: "read", label: "Read" },
            { value: "source", label: "Source" },
          ]}
          onChange={(mode) => {
            setContents(false)
            update({ mode })
          }}
        />
        {!!doc.headings.length && (
          <Scroll className="contents-list">
            <JumpList
              id="outline"
              title="On this page"
              current={section}
              items={doc.headings.map((h) => ({ ...h, id: String(h.line) }))}
              onSelect={(next) => {
                setContents(false)
                jump(next)
              }}
            />
          </Scroll>
        )}
      </PopoverContent>
    </Popover>
  )
  return (
    <Split
      levels={[
        {
          show: () => ({
            title: "Promptware",
            name,
            reads: [read, apps],
            side: (
              <Outline
                top={
                  <SearchField
                    placeholder="Find…"
                    search={q}
                    onSearch={(q) => update({ q: q || null, file: null, line: null, mode: null }, true)}
                  />
                }
              >
                {type && <Narrowed type={type} />}
                <Navigation
                  babas={apps.data ?? {}}
                  launch={launch}
                  entries={visible}
                  path={path}
                  filtered={!!(q || type)}
                  busy={read.busy}
                />
              </Outline>
            ),
          }),
        },
        {
          fields: ["file"],
          open: !!(requested || line),
          home: true,
          keep: true,
          leave: { line: null, mode: null },
          show: () => ({
            title: active?.title ?? (read.busy ? "" : "No match"),
            name,
            detail: (
              <span id="path" title={path}>
                {path}
              </span>
            ),
            actions: active && (
              <>
                {selected && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Clear selection"
                    hint="Clear selection"
                    onClick={() => update({ line: null, mode: source ? "source" : null })}
                  >
                    Line {number} ×
                  </Button>
                )}
                {contentsButton}
              </>
            ),
            work: (
              <Custom>
                {active && body !== undefined ? (
                  <Paper
                    path={path}
                    files={files}
                    lines={lines}
                    index={doc}
                    line={line}
                    selected={selected}
                    query={q}
                    source={source}
                    jump={jump}
                    onSection={setSection}
                  />
                ) : (
                  !read.busy && (
                    <Stack align="center" className="missing">
                      <Text tone="muted">{requested ? "File missing or filtered out" : "No matching files"}</Text>
                      <Button variant="outline" onClick={reset}>
                        All files
                      </Button>
                    </Stack>
                  )
                )}
              </Custom>
            ),
          }),
        },
      ]}
    />
  )
}
mount(<Promptware />)
