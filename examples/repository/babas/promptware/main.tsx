// Find instructions, follow skill references and address precise source passages.
import type skill from "../../tools/index.ts"
import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { List, RefreshCw } from "lucide-react"
import {
  Button,
  client,
  cn,
  field,
  Inline,
  JumpList,
  mount,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Reader,
  Scroll,
  Section,
  Segmented,
  Stack,
  Text,
  update,
  useDescription,
  useFrame,
  useResource,
  voss,
} from "voss"
import { documentIndex, library } from "./document.ts"
import type { SkillBaba } from "./navigation.tsx"
import { Navigation, openFile } from "./navigation.tsx"
import { Reading } from "./reading.tsx"
import "./promptware.css"

const tools = client<typeof skill>()

const empty: Record<string, string> = {}

function Promptware() {
  const frame = useFrame()
  const { data: files = empty, busy, waiting, error, refresh } = useResource(() => tools.promptware.files())
  const apps = useResource(() => tools.promptware.babas())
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
          <span id="path" title={path}>
            {path ? (
              <>
                <bdi className="full">{path}</bdi>
                <bdi className="short">{active?.title ?? path}</bdi>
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
              <Button variant="ghost" size="icon" hint="Contents">
                <List />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" collisionPadding={10} aria-label="Contents" className="contents-panel">
              <Inline between>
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
                  <RefreshCw /> Refresh
                </Button>
              </Inline>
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
        </>
      }
    >
      {(error || unavailable || apps.error) && (
        <Section>
          <Text role="alert" tone="danger">
            {error || unavailable || "Baba links unavailable"}
          </Text>
        </Section>
      )}
      <Scroll id="source" ref={pane} onScroll={trackHeading}>
        {body === undefined ? (
          !busy && (
            <Stack align="center" className="missing">
              <Text tone="muted">{requested ? "File missing or filtered out" : "No matching files"}</Text>
              <Button variant="outline" onClick={reset}>
                All files
              </Button>
            </Stack>
          )
        ) : (
          <>
            {line && !selected && (
              <p role="status" className="missing-line">
                Line {line} unavailable{" "}
                <Button variant="ghost" onClick={() => update({ line: null })}>
                  Clear selection
                </Button>
              </p>
            )}
            {source ? (
              <div
                className="lines"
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
                      className={cn(/^#{1,6} /.test(text) && "heading", number === i + 1 && "active")}
                      aria-pressed={i + 1 === number}
                      data-match={match || undefined}
                      tabIndex={i + 1 === (selected ? number : 1) ? 0 : -1}
                      onClick={() => jump(String(i + 1))}
                    >
                      <span>{i + 1}</span>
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
      </Scroll>
    </Reader>
  )
}
mount(<Promptware />)
