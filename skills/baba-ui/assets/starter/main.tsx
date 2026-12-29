// A filterable React inspector with shareable selections and an explicit missing state.
import { FileText, Files, Star } from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Workspace,
  field,
  mount,
  update,
  useDescription,
  useFrame,
} from "@voss/baba"

const items = [
  { id: "outline", title: "Outline", meta: "Draft", text: "Two approaches to the opening scene." },
  { id: "credits", title: "Credits", meta: "Ready", text: "Cast and production team." },
]

function Inspector() {
  const frame = useFrame()
  const group = field(frame, "group"),
    search = field(frame, "q"),
    id = field(frame, "item")
  const results = items.filter(
    (item) => (!group || item.meta === group) && item.title.toLowerCase().includes(search.toLowerCase())
  )
  const selected = id ? results.find((item) => item.id === id) : results[0]
  useDescription(frame, { title: selected?.title ?? "Documents" })
  return (
    <Workspace
      placeholder="Search documents"
      search={search}
      onSearch={(q) => update({ q: q || null, item: null }, true)}
      groups={[
        {
          title: "Documents",
          items: [
            { id: "", label: "All", icon: Files, count: items.length },
            { id: "Ready", label: "Ready", icon: Star },
          ],
        },
      ]}
      group={group}
      onGroup={(value) => update({ group: value || null, item: null })}
      open={!!id}
      onBack={() => update({ item: null })}
      list={
        <Collection
          title="Documents"
          id="documents"
          items={results.map((item) => ({ ...item, icon: FileText }))}
          selected={selected?.id}
          onSelect={(item) => update({ item })}
        />
      }
    >
      <Detail>
        <DetailHeader>
          <h1 className="text-lg font-semibold">{selected?.title ?? "No matching document"}</h1>
        </DetailHeader>
        <div className="pane p-4 text-base">
          {selected?.text ?? (
            <Button variant="outline" onClick={() => update({ q: null, item: null, group: null })}>
              All documents
            </Button>
          )}
        </div>
      </Detail>
    </Workspace>
  )
}
mount(<Inspector />)
