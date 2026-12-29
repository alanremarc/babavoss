// Browse one skill at a time, or jump straight to a matching document.
import { Fragment, useLayoutEffect, useRef } from "react"
import { ChevronDown, CodeXml, FileText, X } from "lucide-react"
import { ActionMenu, Hint, Mark, SearchField, cn, update } from "@voss/baba"
import type { DocumentEntry } from "./document.ts"

export function openFile(file: string, mode: string | null = null) {
  update({ file, type: null, q: null, line: null, mode })
}

const views: Record<string, string> = { "AGENTS.md": "Instructions", "SKILL.md": "Skills", ref: "References" }

export type SkillBaba = { id: string; title: string; path: string }

export function Navigation({
  babas,
  launch,
  entries,
  path,
  type,
  query,
  busy,
  close,
}: {
  babas: Record<string, SkillBaba[]>
  launch: (baba: SkillBaba) => void
  entries: DocumentEntry[]
  path: string
  type: string
  query: string
  busy: boolean
  close: () => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const filtered = !!(query || type)
  const active = entries.find((doc) => doc.path === path)
  const skills = entries.filter((doc) => doc.path === doc.owner)
  const children = entries.filter((doc) => doc.owner && doc.owner === active?.owner && doc.path !== doc.owner)

  useLayoutEffect(() => {
    const current = list.current?.querySelector("[aria-current=page]")
    current?.scrollIntoView({ block: "nearest" })
  }, [path, filtered])

  function choose(file: string, mode?: string) {
    close()
    openFile(file, mode)
  }

  function row(doc: DocumentEntry, expanded = false) {
    const apps = doc.owner === doc.path ? babas[doc.path] : undefined
    return (
      <div key={doc.path} className="flex items-center rounded-full hover:bg-muted has-[[aria-current=page]]:bg-accent">
        <button
          data-object={doc.path}
          type="button"
          title={doc.path}
          aria-current={path === doc.path ? "page" : undefined}
          className={cn(
            "flex min-h-7.5 flex-1 items-center gap-1.5 rounded-full px-2.5 py-1 text-left outline-offset-[-2px] aria-[current=page]:font-medium aria-[current=page]:text-foreground pointer-coarse:min-h-10",
            expanded && "font-medium"
          )}
          onClick={() => choose(doc.path)}
        >
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{filtered ? doc.label : doc.title}</span>
          {expanded && <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />}
        </button>
        {apps?.length ? (
          <span className="flex max-w-[50%] flex-wrap justify-end pr-2 pointer-coarse:pr-0">
            {apps.map((app) => (
              <Hint key={app.id} label={app.title}>
                <button
                  type="button"
                  aria-label={"Open " + app.title}
                  className="relative grid h-8 w-4 place-items-center rounded-sm outline-offset-[-1px] not-first:-ml-0.5 hover:z-10 focus-visible:z-10 pointer-coarse:size-8 pointer-coarse:not-first:ml-0"
                  onClick={() => {
                    close()
                    launch(app)
                  }}
                >
                  <Mark
                    id={app.id}
                    className="size-4 rounded-full ring-1 ring-background transition-transform hover:scale-110 pointer-coarse:size-5"
                  />
                </button>
              </Hint>
            ))}
          </span>
        ) : null}
      </div>
    )
  }

  return (
    <>
      <div className="flex shrink-0">
        <SearchField
          className="h-12 rounded-none border-0 border-b border-border-subtle bg-transparent px-2 focus-within:border-ring"
          placeholder="Find…"
          search={query}
          onSearch={(q) => update({ q: q || null, file: null, line: null, mode: null }, true)}
        />
      </div>
      {type && (
        <button
          className="flex items-center justify-between rounded-full px-2 py-1 text-sm text-muted-foreground hover:bg-muted"
          aria-label="Show all promptware"
          onClick={() => update({ type: null })}
        >
          {views[type] ?? type}
          <X className="size-3.5" />
        </button>
      )}
      <ActionMenu
        actions={(target) => {
          const file = target.closest<HTMLElement>("[data-object]")?.dataset.object
          return file
            ? [
                { label: "Open file", icon: FileText, run: () => choose(file) },
                { label: "View source", icon: CodeXml, run: () => choose(file, "source") },
              ]
            : []
        }}
      >
        <div
          id="files"
          className="pane flex-1 text-base"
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
          {!busy && !entries.length && <p className="p-2 text-sm text-muted-foreground">No matching files</p>}
          {filtered ? (
            entries.map((doc) => row(doc))
          ) : (
            <>
              {entries.filter((doc) => !doc.owner).map((doc) => row(doc))}
              {!!skills.length && <h2 className="mt-4 mb-1 px-2 text-xs font-medium text-subtle-foreground">Skills</h2>}
              {skills.map((skill) => {
                const expanded = active?.owner === skill.path && children.length > 0
                return (
                  <Fragment key={skill.path}>
                    {row(skill, expanded)}
                    {expanded && (
                      <div className="my-1 ml-3 border-l pl-1.5 text-sm text-muted-foreground">
                        {children.map((doc) => row(doc))}
                      </div>
                    )}
                  </Fragment>
                )
              })}
            </>
          )}
        </div>
      </ActionMenu>
    </>
  )
}
