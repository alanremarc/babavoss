// Browse project instructions and address a file, section or individual line.
import { useLayoutEffect, useMemo, useRef } from "react"
import { BookOpen, Files, Layers, FileText } from "lucide-react"
import {
  Button,
  Collection,
  Detail,
  DetailHeader,
  Footer,
  Picker,
  Refresh,
  Workspace,
  cn,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
  voss,
} from "@voss/baba"

const kinds = [
  { id: "", label: "All files", icon: Files },
  { id: "AGENTS.md", label: "Instructions", icon: BookOpen },
  { id: "SKILL.md", label: "Skills", icon: Layers },
  { id: "ref", label: "References", icon: FileText },
]
const kind = (path: string) => kinds.find((k) => k.id === path.split("/").pop()) ?? kinds[3]!
function outline(lines: string[]) {
  const sections: { line: number; title: string }[] = []
  let fence = false
  lines.forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) fence = !fence
    if (!fence && /^#{1,6}\s/.test(text)) sections.push({ line: i + 1, title: text.replace(/^#+\s+/, "") })
  })
  return sections
}
function related(files: Record<string, string>, path: string, body: string) {
  const targets = new Set<string>()
  const origin = "https://files.invalid/"
  for (const [, link] of body.matchAll(/\]\(([^)\s]+\.md)(?:#[^)]*)?\)/gi)) {
    try {
      const url = new URL(link!, origin + path)
      const target = decodeURIComponent(url.pathname.slice(1))
      if (url.origin + "/" === origin && path !== target && Object.hasOwn(files, target)) targets.add(target)
    } catch {
      /* Ignore an invalid Markdown destination. */
    }
  }
  const root = path.split("/references/")[0] + "/SKILL.md"
  if (Object.hasOwn(files, root)) targets.add(root)
  return [...targets]
}

function Promptware() {
  const frame = useFrame()
  const {
    data: files = {},
    busy,
    waiting,
    error,
    refresh,
  } = useResource(() => voss.host.read<Record<string, string>>("files"))
  const type = field(frame, "type"),
    q = field(frame, "q"),
    requested = field(frame, "file"),
    line = field(frame, "line")
  const search = q.toLowerCase()
  const index = useMemo(
    () => Object.entries(files).map(([path, text]) => ({ path, text: (path + "\n" + text).toLowerCase() })),
    [files]
  )
  const matches = useMemo(
    () => index.filter((entry) => entry.text.includes(search)).map((entry) => entry.path),
    [index, search]
  )
  const visible = matches.filter((p) => !type || kind(p).id === type)
  const path = requested || (visible.includes("AGENTS.md") ? "AGENTS.md" : (visible[0] ?? ""))
  const body = visible.includes(path) ? files[path] : undefined
  const lines = useMemo(() => body?.split("\n") ?? [], [body])
  const sections = useMemo(() => outline(lines), [lines]),
    refs = useMemo(() => related(files, path, body ?? ""), [files, path, body])
  const number = Number(line),
    selected = Number.isInteger(number) && number > 0 && number <= lines.length
  const active = sections.filter((s) => s.line <= number).at(-1)
  const count = lines.filter((t) => t.includes("**Boundary")).length
  const Symbol = kind(path).icon
  const source = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = source.current!
    root.scrollTop = 0
  }, [path])
  useLayoutEffect(() => {
    const root = source.current!
    const target = root.querySelector(".active") ?? root.querySelector("[data-match]")
    if (target) {
      const offset = target.getBoundingClientRect().top - root.getBoundingClientRect().top
      if (offset < 0 || offset + target.clientHeight > root.clientHeight)
        root.scrollTop += offset - root.clientHeight / 3
    }
  }, [number, path, q, body])
  useDescription(frame, {
    title: requested || line ? path + (line ? " · " + line : "") : q ? "Search · " + q : "Promptware",
  })
  const choose = (file: string) => update({ file, line: null })
  return (
    <Workspace
      placeholder="Search files and instructions"
      search={q}
      onSearch={(q) => update({ q: q || null, file: null, line: null }, true)}
      group={type}
      onGroup={(type) => update({ type: type || null, file: null, line: null })}
      groups={[
        {
          title: "Project",
          items: kinds.map((k) => ({ ...k, count: matches.filter((p) => !k.id || kind(p).id === k.id).length })),
        },
      ]}
      pickerID="type"
      error={error}
      actions={
        <>
          <span className="hidden text-xs text-muted-foreground lg:block">Working tree</span>
          <Refresh busy={busy} onClick={refresh} />
        </>
      }
      list={
        <Collection
          title="Files"
          id="files"
          items={visible.map((p) => {
            const parts = p.split("/"),
              name = parts.pop()!
            return {
              id: p,
              label: p,
              title: name === "SKILL.md" ? (parts.at(-1) ?? name) : name,
              meta: name === "SKILL.md" ? p : parts.join("/") || "Project root",
              icon: kind(p).icon,
            }
          })}
          selected={path}
          onSelect={choose}
          menu={(file) => [
            { label: "Open file", icon: FileText, run: () => choose(file) },
            {
              label: "Show only this kind",
              icon: Layers,
              run: () => update({ file, type: kind(file).id, line: null }),
            },
          ]}
          empty={busy ? (waiting ? "Reading files…" : "") : "No matching files"}
        />
      }
    >
      <Detail>
        <DetailHeader>
          <div className="flex items-center gap-2">
            <Symbol className="size-4 shrink-0 text-muted-foreground" />
            <h1 id="path" title={path} className="flex-1 truncate text-base font-semibold">
              {path || (busy ? (waiting ? "Reading files…" : "") : "No match")}
            </h1>
          </div>
          <div className="flex h-7 items-center gap-2">
            <Picker
              id="outline"
              className="flex-1"
              aria-label="Section"
              disabled={!sections.length}
              value={active?.line ?? ""}
              onChange={(e) => update({ file: path, line: e.target.value || null })}
            >
              <option value="">Sections · {sections.length}</option>
              {sections.map((s) => (
                <option key={s.line} value={s.line}>
                  {s.title}
                </option>
              ))}
            </Picker>
            {!!refs.length && (
              <Picker
                id="related"
                className="max-w-[44%]"
                aria-label="Related files"
                value=""
                onChange={(e) => {
                  if (e.target.value) update({ file: e.target.value, type: null, q: null, line: null })
                }}
              >
                <option value="">Related files · {refs.length}</option>
                {refs.map((r) => (
                  <option key={r} value={r}>
                    {r.split("/").pop()}
                  </option>
                ))}
              </Picker>
            )}
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{lines.length} lines</span>
          </div>
        </DetailHeader>
        <div
          id="source"
          ref={source}
          className="pane flex-1 p-2 font-mono text-sm leading-5 max-[681px]:h-[48dvh] max-[681px]:flex-none"
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
            e.preventDefault()
            const b = e.target as HTMLButtonElement
            const next = e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling
            if (next instanceof HTMLElement) next.focus()
          }}
        >
          {!busy && body === undefined && (
            <p className="p-3 text-muted-foreground">{path ? "File missing or filtered out" : "No matching files"}</p>
          )}
          {lines.map((text, i) => {
            const match = !!q && text.toLowerCase().includes(search)
            return (
              <button
                key={i}
                type="button"
                className={cn(
                  "grid w-full grid-cols-[4ch_1fr] items-baseline gap-3 rounded-sm px-1.5 py-0.5 text-left whitespace-pre-wrap [overflow-wrap:anywhere] outline-offset-[-2px] hover:bg-muted",
                  /^#{1,6} /.test(text) && "font-semibold",
                  match && "bg-selection/10",
                  number === i + 1 && "active bg-selection/15 inset-ring-1 inset-ring-selection/30"
                )}
                aria-pressed={i + 1 === number}
                data-match={match || undefined}
                tabIndex={i + 1 === (selected ? number : 1) ? 0 : -1}
                onClick={() => update({ file: path, line: String(i + 1) })}
              >
                <span className="text-right font-normal text-subtle-foreground select-none">{i + 1}</span>
                <span>{text || " "}</span>
              </button>
            )
          })}
        </div>
        <Footer>
          <span className="flex-1 truncate">
            {line
              ? selected
                ? "Line " + line + " · " + (active?.title || path)
                : "Line " + line + " unavailable"
              : count + (count === 1 ? " boundary" : " boundaries")}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={!requested && !line && !q && !type}
            onClick={() => update(selected ? { line: null } : { file: null, line: null, q: null, type: null })}
          >
            Clear selection
          </Button>
        </Footer>
      </Detail>
    </Workspace>
  )
}
mount(<Promptware />)
