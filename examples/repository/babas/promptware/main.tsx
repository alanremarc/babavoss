// Find instructions, follow skill references and address precise source passages.
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { List, RefreshCw } from "lucide-react"
import {
  Button,
  JumpList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Reader,
  Segmented,
  cn,
  field,
  mount,
  update,
  useDescription,
  useFrame,
  useResource,
  voss,
} from "@voss/baba"
import { documentIndex, library } from "./document.ts"
import type { SkillBaba } from "./navigation.tsx"
import { Navigation, openFile } from "./navigation.tsx"
import { Reading } from "./reading.tsx"

const empty: Record<string, string> = {}

function Promptware() {
  const frame = useFrame()
  const {
    data: files = empty,
    busy,
    waiting,
    error,
    refresh,
  } = useResource(() => voss.host.read<Record<string, string>>("files"))
  const apps = useResource(() => voss.host.read<Record<string, SkillBaba[]>>("skillBabas"))
  const [unavailable, setUnavailable] = useState("")
  function launch(baba: SkillBaba) {
    setUnavailable("")
    void voss.open(baba.path).catch(() => setUnavailable(baba.title + " unavailable"))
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
  const pane = useRef<HTMLDivElement>(null)
  const [section, setSection] = useState("")
  const anchors = useRef<HTMLElement[]>([])
  function trackHeading() {
    const root = pane.current!
    const top = root.getBoundingClientRect().top + 72
    const active = anchors.current.findLast((el) => el.getBoundingClientRect().top <= top)
    setSection(active?.dataset.line ?? "")
  }
  useLayoutEffect(() => {
    const root = pane.current!
    const headingLines = new Set(doc.headings.map((h) => h.line))
    anchors.current = Array.from(
      root.querySelectorAll<HTMLElement>(source ? "button[data-line]" : "article :is(h1,h2,h3,h4,h5,h6)")
    ).filter((el) => headingLines.has(Number(el.dataset.line)))
    root.scrollTop = 0
    const target = source
      ? root.querySelector<HTMLElement>(selected ? ".active" : "[data-match]")
      : selected
        ? Array.from(root.querySelectorAll<HTMLElement>("[data-line]")).findLast(
            (el) => Number(el.dataset.line) <= number && Number(el.dataset.end) >= number
          )
        : undefined
    if (target) {
      if (!source) target.classList.add("passage")
      root.scrollTop = target.getBoundingClientRect().top - root.getBoundingClientRect().top - 40
    }
    trackHeading()
    return () => target?.classList.remove("passage")
  }, [number, path, q, body, source])
  useDescription(frame, {
    title: requested || line ? path + (line ? " · " + line : "") : q ? "Search · " + q : "Promptware",
  })
  function jump(next: string) {
    if (line === next) {
      pane.current?.querySelector(".passage, .active")?.scrollIntoView({ block: "center" })
      return
    }
    update({ file: path, line: next, mode: source ? null : "read" })
  }
  const reset = () => update({ file: null, q: null, type: null, line: null, mode: null })
  return (
    <Reader
      compact
      navigationLabel="Promptware"
      navigation={(close) => (
        <Navigation
          babas={apps.data ?? {}}
          launch={launch}
          entries={visible}
          path={path}
          type={type}
          query={q}
          busy={busy}
          close={close}
        />
      )}
      toolbar={
        <>
          <span
            id="path"
            title={path}
            className="min-w-0 flex-1 truncate text-sm text-muted-foreground [direction:rtl] text-left"
          >
            {path ? (
              <>
                <bdi className="hidden min-[540px]:inline">{path}</bdi>
                <bdi className="min-[540px]:hidden">{active?.title ?? path}</bdi>
              </>
            ) : busy ? (
              waiting ? (
                "Reading files…"
              ) : (
                ""
              )
            ) : (
              "No match"
            )}
          </span>
          {selected && (
            <Button
              variant="ghost"
              aria-label="Clear selection"
              hint="Clear selection"
              onClick={() => update({ line: null, mode: source ? "source" : null })}
            >
              Line {number} ×
            </Button>
          )}
          <Popover open={contents} onOpenChange={setContents}>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                className="size-9 p-0 text-muted-foreground"
                aria-label="Contents"
                hint="Contents"
              >
                <List className="size-4" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              collisionPadding={10}
              aria-label="Contents"
              className="max-w-[calc(100vw-20px)] gap-2"
            >
              <div className="flex items-center justify-between">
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
                <Button
                  id="reload"
                  variant="ghost"
                  aria-label="Refresh"
                  disabled={busy}
                  onClick={() => {
                    setContents(false)
                    setUnavailable("")
                    apps.refresh()
                    refresh()
                  }}
                >
                  <RefreshCw className={busy && waiting ? "animate-spin" : ""} /> Refresh
                </Button>
              </div>
              {!!doc.headings.length && (
                <div className="pane max-h-[60dvh] border-t border-border-subtle pt-3 [&_nav]:mb-0">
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
                </div>
              )}
            </PopoverContent>
          </Popover>
        </>
      }
    >
      {(error || unavailable || apps.error) && (
        <p role="alert" className="px-5 py-2 text-destructive">
          {error || unavailable || "Baba links unavailable"}
        </p>
      )}
      <div id="source" ref={pane} className="pane flex-1" onScroll={trackHeading}>
        {body === undefined ? (
          !busy && (
            <div className="grid justify-items-center gap-4 py-16 text-muted-foreground">
              {requested ? "File missing or filtered out" : "No matching files"}
              <Button variant="outline" onClick={reset}>
                All files
              </Button>
            </div>
          )
        ) : (
          <>
            {line && !selected && (
              <p role="status" className="p-4">
                Line {line} unavailable{" "}
                <Button variant="ghost" onClick={() => update({ line: null })}>
                  Clear selection
                </Button>
              </p>
            )}
            {source ? (
              <div
                className="px-2 pt-5 pb-28 font-mono text-sm leading-5 sm:px-6"
                onKeyDown={(e) => {
                  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return
                  e.preventDefault()
                  const b = e.target as HTMLButtonElement
                  const next = e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling
                  if (next instanceof HTMLElement) next.focus()
                }}
              >
                {lines.map((text, i) => {
                  const match = !!q && text.toLowerCase().includes(search)
                  return (
                    <button
                      key={i}
                      data-line={i + 1}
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
                      onClick={() => jump(String(i + 1))}
                    >
                      <span className="text-right font-normal text-subtle-foreground select-none">{i + 1}</span>
                      <span>{text || " "}</span>
                    </button>
                  )
                })}
              </div>
            ) : (
              <Reading
                path={path}
                files={files}
                markdown={doc.markdown}
                description={doc.description}
                follow={openFile}
              />
            )}
          </>
        )}
      </div>
    </Reader>
  )
}
mount(<Promptware />)
