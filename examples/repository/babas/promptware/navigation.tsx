// Browse one skill at a time, or jump straight to a matching document.
import { Fragment, useLayoutEffect, useRef } from "react"
import { ChevronDown, CodeXml, FileText, X } from "lucide-react"
import { ActionMenu, Hint, Mark, SearchField, Text, update } from "voss"
import type { DocumentEntry } from "./document.ts"

export function openFile(file: string, mode: string | null = null) {
  update({ file, type: null, q: null, line: null, mode })
}

const views: Record<string, string> = { "AGENTS.md": "Instructions", "SKILL.md": "Skills", ref: "References" }

export type SkillBaba = { id: string; title: string; path: string }

export function Find({ type, query }: { type: string; query: string }) {
  return (
    <>
      <SearchField
        placeholder="Find…"
        search={query}
        onSearch={(q) => update({ q: q || null, file: null, line: null, mode: null }, true)}
      />
      {type && (
        <button className="narrowed" aria-label="Show all promptware" onClick={() => update({ type: null })}>
          {views[type] ?? type}
          <X />
        </button>
      )}
    </>
  )
}

export function Navigation({
  babas,
  launch,
  entries,
  path,
  filtered,
  busy,
}: {
  babas: Record<string, SkillBaba[]>
  launch: (baba: SkillBaba) => void
  entries: DocumentEntry[]
  path: string
  /** Whether a search or a kind leaves some out. Then each row says which skill it belongs to. */
  filtered: boolean
  busy: boolean
}) {
  const list = useRef<HTMLDivElement>(null)
  const active = entries.find((doc) => doc.path === path)
  const skills = entries.filter((doc) => doc.path === doc.owner)
  const children = entries.filter((doc) => doc.owner && doc.owner === active?.owner && doc.path !== doc.owner)

  useLayoutEffect(() => {
    const current = list.current?.querySelector("[aria-current=page]")
    current?.scrollIntoView({ block: "nearest" })
  }, [path, filtered])

  function row(doc: DocumentEntry, expanded = false) {
    const apps = doc.owner === doc.path ? babas[doc.path] : undefined
    return (
      <div key={doc.path} className="file">
        <button
          data-object={doc.path}
          type="button"
          title={doc.path}
          aria-current={path === doc.path ? "page" : undefined}
          className={expanded ? "expanded" : undefined}
          onClick={() => openFile(doc.path)}
        >
          <span>{filtered ? doc.label : doc.title}</span>
          {expanded && <ChevronDown />}
        </button>
        {apps?.length ? (
          <span className="babas">
            {apps.map((app) => (
              <Hint key={app.id} label={app.title}>
                <button type="button" aria-label={"Open " + app.title} onClick={() => launch(app)}>
                  <Mark id={app.id} />
                </button>
              </Hint>
            ))}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <ActionMenu
      actions={(target) => {
        const file = target.closest<HTMLElement>("[data-object]")?.dataset.object
        return file
          ? [
              { label: "Open file", icon: FileText, run: () => openFile(file) },
              { label: "View source", icon: CodeXml, run: () => openFile(file, "source") },
            ]
          : []
      }}
    >
      <div
        id="files"
        ref={list}
        onKeyDown={(e) => {
          const rows = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-object]"))
          const i = rows.indexOf(e.target as HTMLButtonElement)
          if (i < 0) return
          const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key]
          if (next === undefined) return
          e.preventDefault()
          rows[next]?.focus()
        }}
      >
        {!busy && !entries.length && <Text tone="muted">No matching files</Text>}
        {filtered ? (
          entries.map((doc) => row(doc))
        ) : (
          <>
            {entries.filter((doc) => !doc.owner).map((doc) => row(doc))}
            {!!skills.length && <h2>Skills</h2>}
            {skills.map((skill) => {
              const expanded = active?.owner === skill.path && children.length > 0
              return (
                <Fragment key={skill.path}>
                  {row(skill, expanded)}
                  {expanded && <div className="owned">{children.map((doc) => row(doc))}</div>}
                </Fragment>
              )
            })}
          </>
        )}
      </div>
    </ActionMenu>
  )
}
