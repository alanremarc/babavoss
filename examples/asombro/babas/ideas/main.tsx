// Asombro keeps drafts, selections and notebook keys inside the isolated React document.
import { tools } from "../../dist/client.ts"
import { useState, useRef, useEffect } from "react"
import {
  Archive,
  Check,
  CircleCheck,
  CircleHelp,
  FlaskConical,
  History,
  Lightbulb,
  LockKeyhole,
  Plus,
  Sprout,
  Tag,
} from "lucide-react"
import {
  Badge,
  Button,
  Collection,
  Detail,
  DetailHeader,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Footer,
  Input,
  Mark,
  Picker,
  Workspace,
  mount,
  exactly,
  useResource,
  voss,
  when,
} from "@voss/baba"
import { decrypt, seal, unlock } from "./notebook.ts"
import type { Idea, Notebook } from "./notebook.ts"

const stages = [
  { id: "Seed", icon: Sprout },
  { id: "Question", icon: CircleHelp },
  { id: "Experiment", icon: FlaskConical },
  { id: "Decision", icon: CircleCheck },
  { id: "Archive", icon: Archive },
]
const symbol = (stage: string) => stages.find((s) => s.id === stage)?.icon ?? Lightbulb
const tagsOf = (i: Idea) =>
  new Set(
    i.tags
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  )
const empty = (filter = ""): Idea => ({
  id: "",
  title: "",
  text: "",
  tags: filter.startsWith("tag:") ? filter.slice(4) : "",
  stage: stages.some((s) => s.id === filter) ? filter : "Seed",
  updated: 0,
})

function Asombro() {
  const { data, error } = useResource(() => tools.notebook.load())
  const [book, setBook] = useState<Notebook>()
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const pass = useRef<HTMLInputElement>(null),
    again = useRef<HTMLInputElement>(null)
  useEffect(() => {
    void voss.hud.describe({ title: "Ideas" })
  }, [])
  if (book) return <Editor initial={book} />
  const create = data?.revision === 0
  async function enter() {
    if (!data || busy) return
    const secret = pass.current!.value
    if (create && (secret.length < 14 || secret !== again.current!.value))
      return setMessage("Enter matching passphrases of at least 14 characters.")
    setBusy(true)
    try {
      setBook(await unlock(secret, data))
    } catch {
      setMessage("Could not unlock this notebook. Check your passphrase and revision.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <main
      className="mx-auto mt-[12dvh] grid w-[min(360px,92vw)] gap-4 rounded-xl border bg-card p-6 shadow-xs"
      onKeyDown={(e) => {
        if (e.key === "Enter") void enter()
      }}
    >
      <div className="flex items-center gap-2">
        <Mark id="project/asombro/ideas" className="size-6" />
        <h1 className="flex-1 text-lg font-semibold">Asombro</h1>
        <Badge variant="secondary">Private</Badge>
      </div>
      <div className="grid gap-2">
        <Input
          ref={pass}
          type="password"
          id="pass"
          autoComplete="off"
          placeholder="Notebook passphrase"
          aria-label="Notebook passphrase"
          className="h-9"
        />
        {create && (
          <Input
            ref={again}
            type="password"
            id="again"
            autoComplete="off"
            placeholder="Confirm passphrase"
            aria-label="Confirm passphrase"
            className="h-9"
          />
        )}
      </div>
      {(message || error) && (
        <p role="alert" className="text-destructive">
          {message || error}
        </p>
      )}
      <Button id="enter" disabled={!data || busy} onClick={enter}>
        <LockKeyhole />
        {create ? "Create private notebook" : "Unlock"}
      </Button>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {create ? "Use at least 14 characters. " : ""}Encrypted on this computer only. A lost passphrase or disk cannot
        be recovered.
      </p>
    </main>
  )
}

function Editor({ initial }: { initial: Notebook }) {
  const [book, setBook] = useState(initial)
  const [preview, setPreview] = useState<{ revision: number; items: Idea[] }>()
  const [selected, setSelected] = useState(initial.items[0])
  const [draft, setDraft] = useState(() => initial.items[0] ?? empty())
  const [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState(""),
    [query, setQuery] = useState("")
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(!initial.items.length)
  const [dialog, setDialog] = useState<"history" | "restore">()
  const [choice, setChoice] = useState(0)
  const title = useRef<HTMLInputElement>(null)
  const items = preview?.items ?? book.items
  const tags = new Map<string, number>()
  const matches = items.filter((i) =>
    [i.title, i.text, i.stage, i.tags].some((v) => v.toLowerCase().includes(query.toLowerCase()))
  )
  for (const item of items) for (const tag of tagsOf(item)) tags.set(tag, 0)
  for (const item of matches) for (const tag of tagsOf(item)) tags.set(tag, (tags.get(tag) ?? 0) + 1)
  const showing = matches.filter(
    (i) => !filter || i.stage === filter || (filter.startsWith("tag:") && tagsOf(i).has(filter.slice(4)))
  )
  const readonly = busy || !!preview
  const Symbol = symbol(draft.stage)
  function pick(item?: Idea) {
    setSelected(item)
    setDraft(item ?? empty(filter))
    setDirty(false)
    void voss.hud.dirty(false)
    setError("")
  }
  function edit(key: "title" | "text" | "tags" | "stage", value: string) {
    if (readonly) return
    setDraft((old) => ({ ...old, [key]: value }))
    if (!dirty) void voss.hud.dirty(true)
    setDirty(true)
    setError("")
  }
  async function store(next: Idea[]) {
    setBusy(true)
    try {
      const data = await seal(book, next)
      const revision = await tools.notebook.save({ revision: book.revision, ...data })
      setBook({ ...book, revision, items: next })
      setPreview(undefined)
      if (filter.startsWith("tag:") && !next.some((i) => tagsOf(i).has(filter.slice(4)))) setFilter("")
      return true
    } catch (e) {
      const conflict = e instanceof Error && e.message.includes("revision_conflict")
      setError(conflict ? "Another tab saved first. Copy your changes before reopening." : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }
  // Moving on keeps the edit. Only a failed save holds the person where they are.
  async function keep(then?: (ideas: Idea[]) => void) {
    if (busy) return
    if (!dirty) return then?.(items)
    const written = draft.title.trim() || draft.text.trim().split("\n")[0]!.slice(0, 80) || (draft.id && "Untitled idea")
    if (!written) {
      pick(selected)
      return then?.(items)
    }
    const item = { ...draft, title: written, id: draft.id || crypto.randomUUID(), updated: Date.now() }
    const next = [item, ...items.filter((i) => i.id !== item.id)]
    if (!(await store(next))) return
    pick(item)
    then?.(next)
  }
  async function restore(ideas: Idea[]) {
    if (!busy && (await store(ideas))) pick(ideas.find((i) => i.id === selected?.id) ?? ideas[0])
  }
  function choose(id: string) {
    setEditing(true)
    if (id !== selected?.id) void keep((ideas) => pick(ideas.find((i) => i.id === id)))
  }
  function show(revision: number, ideas: Idea[]) {
    setPreview(revision === book.revision ? undefined : { revision, items: ideas })
    setFilter("")
    setQuery("")
    pick(ideas.find((i) => i.id === selected?.id) ?? ideas[0])
  }
  async function inspect() {
    setDialog(undefined)
    const revision = choice || book.revision
    if (revision === book.revision) return show(revision, book.items)
    setBusy(true)
    try {
      const snapshot = await tools.notebook.load({ revision })
      if (!snapshot.data) throw Error("Missing revision")
      show(revision, await decrypt(book.key, snapshot.data))
    } catch {
      setError("Unable to read this revision.")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault()
        if (!dialog) void keep()
      }
    }
    document.addEventListener("keydown", key)
    return () => document.removeEventListener("keydown", key)
  })
  return (
    <Workspace
      placeholder="Search private ideas and tags"
      search={query}
      onSearch={setQuery}
      group={filter}
      onGroup={setFilter}
      groups={[
        { title: "Notebook", items: [{ id: "", label: "All ideas", icon: Lightbulb, count: matches.length }] },
        {
          title: "Stages",
          items: stages.map((s) => ({ ...s, label: s.id, count: matches.filter((i) => i.stage === s.id).length })),
        },
        { title: "Tags", items: [...tags].map(([label, count]) => ({ id: "tag:" + label, label, icon: Tag, count })) },
      ]}
      error={error}
      open={editing}
      onBack={() => void keep(() => setEditing(false))}
      actions={
        <>
          <Button
            id="new"
            variant="outline"
            disabled={readonly}
            onClick={() =>
              void keep(() => {
                pick()
                setEditing(true)
                // The field is only shown on a phone once the editor is.
                requestAnimationFrame(() => title.current?.focus())
              })
            }
          >
            <Plus />
            New idea
          </Button>
          <Button
            variant="ghost"
            id="history"
            aria-label="Notebook revisions"
            hint="Notebook revisions"
            disabled={busy || !book.revision}
            onClick={() =>
              void keep(() => {
                setChoice(0)
                setDialog("history")
              })
            }
          >
            <History />
            <span className="hidden sm:inline">Revisions</span>
          </Button>
          <Button
            variant="ghost"
            id="lock"
            aria-label="Lock notebook"
            hint="Lock notebook"
            disabled={busy}
            onClick={() => void keep(() => void voss.open("./ideas"))}
          >
            <LockKeyhole />
            <span className="hidden sm:inline">Lock</span>
          </Button>
        </>
      }
      list={
        <Collection
          title={filter.replace(/^tag:/, "#") || "Ideas"}
          id="notes"
          selected={selected?.id}
          menu={(id) => {
            const idea = showing.find((i) => i.id === id)!
            return [
              {
                label: "Open idea",
                icon: Lightbulb,
                run: () => choose(id),
              },
              { label: "Show " + idea.stage + " ideas", icon: symbol(idea.stage), run: () => setFilter(idea.stage) },
            ]
          }}
          items={showing.map((i) => ({
            id: i.id,
            title: i.title,
            meta: i.stage + " · " + when(i.updated),
            icon: symbol(i.stage),
          }))}
          onSelect={choose}
          empty={items.length ? "No matching ideas" : "No saved ideas"}
        />
      }
    >
      <Detail id="editor">
        {preview && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted p-2">
            <strong id="previewLabel" className="flex-1">
              Preview of revision {preview.revision} · Read only
            </strong>
            <Button id="exitPreview" variant="ghost" onClick={() => show(book.revision, book.items)}>
              Back to current
            </Button>
            <Button id="restore" variant="outline" onClick={() => setDialog("restore")}>
              Restore notebook…
            </Button>
          </div>
        )}
        <DetailHeader>
          <div className="flex items-center gap-2">
            <Symbol size={16} className="text-muted-foreground" />
            <Input
              id="title"
              ref={title}
              className="h-9 border-transparent bg-transparent px-1 text-lg font-semibold md:text-lg"
              placeholder="Untitled idea"
              aria-label="Title"
              autoComplete="off"
              maxLength={160}
              value={draft.title}
              readOnly={readonly}
              onChange={(e) => edit("title", e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Picker
              id="stage"
              aria-label="Stage"
              disabled={readonly}
              value={draft.stage}
              onChange={(e) => edit("stage", e.target.value)}
            >
              {stages.map((s) => (
                <option key={s.id}>{s.id}</option>
              ))}
            </Picker>
            <Input
              id="tags"
              className="flex-1"
              placeholder="Tags"
              aria-label="Tags"
              title="Comma-separated tags"
              autoComplete="off"
              readOnly={readonly}
              value={draft.tags}
              onChange={(e) => edit("tags", e.target.value)}
            />
          </div>
        </DetailHeader>
        <textarea
          className="pane min-h-40 flex-1 resize-none p-5 text-[14px] leading-6 outline-offset-[-2px]"
          id="text"
          aria-label="Note"
          placeholder="Write an idea…"
          spellCheck={false}
          autoComplete="off"
          value={draft.text}
          readOnly={busy}
          disabled={!!preview}
          onChange={(e) => edit("text", e.target.value)}
        />
        <Footer>
          <span className="min-w-0 flex-1 truncate" role="status">
            {dirty ? (
              "Unsaved changes"
            ) : selected ? (
              <span title={exactly(selected.updated)}>
                Saved {when(selected.updated)} · revision {book.revision}
              </span>
            ) : (
              "New idea"
            )}
          </span>
          <Button
            id="discard"
            variant="ghost"
            className={dirty ? "" : "invisible max-[681px]:hidden"}
            disabled={!dirty || busy}
            onClick={() => pick(selected)}
          >
            Discard edits
          </Button>
          <Button id="save" disabled={readonly || !dirty} onClick={() => void keep()}>
            <Check />
            Save idea
          </Button>
        </Footer>
        <Dialog
          open={dialog === "history"}
          onOpenChange={(open) => {
            if (!open) setDialog(undefined)
          }}
        >
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Notebook revisions</DialogTitle>
            <Picker
              id="versions"
              aria-label="Revision"
              value={choice || book.revision}
              onChange={(e) => setChoice(Number(e.target.value))}
            >
              {Array.from({ length: book.revision }, (_, i) => book.revision - i).map((n) => (
                <option key={n} value={n}>
                  Revision {n}
                  {n === book.revision ? " · current" : ""}
                </option>
              ))}
            </Picker>
            <Button id="preview" onClick={inspect}>
              Preview notebook
            </Button>
          </DialogContent>
        </Dialog>
        <Dialog
          open={dialog === "restore"}
          onOpenChange={(open) => {
            if (!open) setDialog(undefined)
          }}
        >
          <DialogContent>
            <DialogTitle>Restore notebook revision {preview?.revision}?</DialogTitle>
            <DialogDescription>
              All ideas will be replaced by this preview. The current notebook stays in revision history.
            </DialogDescription>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" id="cancelRestore" onClick={() => setDialog(undefined)}>
                Cancel
              </Button>
              <Button
                id="applyRestore"
                onClick={() => {
                  setDialog(undefined)
                  if (preview) void restore(preview.items)
                }}
              >
                Restore notebook
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </Detail>
    </Workspace>
  )
}
mount(<Asombro />)
