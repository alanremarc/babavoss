// Explorer's page. The route is the magnification: `/` the tree and what stands over it, `/open/PATH` one file,
// `/journal` and `/journal/N` the questions asked and one of them, `/strokes` and `/strokes/N` the plans, `/maps/...` a
// change as a story. The tree is always beside the page (the map brings its own story instead), its rows carrying the
// three quiet marks; crumbs back out. When the agent opens a file on the person's pane, the page follows it there;
// the file a browser tab shows is its route, its own.
import { useEffect, useRef, type ReactNode } from "react"
import { Content, Frame, Header } from "babavoss/ui"
import { useConventions, useLive, useTab } from "babavoss/ui"
import { MapPage } from "./map.tsx"
import { ExplorationPage, JournalPage, OverviewPage, StrokePage, StrokesPage } from "./memory.tsx"
import { Reader } from "./reader.tsx"
import { atLine } from "./rows.ts"
import { TreeSidebar } from "./tree.tsx"
import { useOwn } from "./session.ts"
import type { Overview } from "./types.ts"

/** A path's folders from the top, the path itself left out: what must be unfolded to show it. */
const above = (path: string) => path.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"))
const unfolded = (folds: string[], paths: string[]) => [...new Set([...folds, ...paths])]

// A route is escaped when read back from the address bar and raw when the page navigates itself: unescape what escapes.
const decoded = (parts: string[]) =>
  parts
    .map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })
    .join("/")

export default function ExplorerPage() {
  const { address, route, navigate, call } = useTab()
  const { side } = useConventions()
  const { view, error } = useLive<Overview>("/")
  const input = useRef<HTMLInputElement>(null)
  const parts = route.split("/").filter(Boolean)
  const pointed = view?.pointed
  const seen = useRef<number | undefined>(undefined)
  const [folds, setFolds] = useOwn<string[]>(`explorer:${address}:folds`, [])
  const [hidden, setHidden] = useOwn(`explorer:${address}:hidden`, false)
  const [query, setQuery] = useOwn(`explorer:${address}:query`, "")

  const opened = parts[0] === "open" ? atLine(decoded(parts.slice(1))) : undefined
  const shown = opened?.path

  // The page follows the agent alone: each time it points (a file, a directory, a name), the count grows. What the person
  // opens, unfolds or filters in another browser tab moves only that tab, and a page that loads or hears a change writes nothing.
  useEffect(() => {
    if (!view) return
    if (seen.current !== undefined && pointed && pointed.n !== seen.current) {
      if (pointed.query !== undefined) setQuery(pointed.query)
      if (pointed.path !== undefined) setFolds((was) => unfolded(was, [...above(pointed.path!), ...(pointed.dir && pointed.path ? [pointed.path] : [])]))
      if (pointed.at && pointed.path !== shown) navigate(pointed.at)
    }
    seen.current = pointed?.n ?? 0
  }, [view, pointed, shown, navigate, setFolds, setQuery])
  // The file this tab shows is unfolded to in its own tree.
  useEffect(() => {
    if (shown) setFolds((was) => unfolded(was, above(shown)))
  }, [shown, setFolds])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "p") {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
    }

    window.addEventListener("keydown", onKey)

    return () => window.removeEventListener("keydown", onKey)
  }, [])

  if (error) return <Content.Error title="Explorer could not load" message={error} />
  if (!view) return null
  if (parts[0] === "maps") return <MapPage parts={parts.slice(1)} />

  const open = (path: string, pin = false) => {
    void call("/", pin ? "pin" : "open", { path })
    navigate(`/open/${path}`)
  }
  const fold = (path: string) => setFolds((was) => (was.includes(path) ? was.filter((it) => it !== path && !it.startsWith(`${path}/`)) : [...was, path]))
  // A file reached by its address (a piece, a link, a pointer) shows as this tab's own until the person opens it.
  const tabs = shown && !view.tabs.some((tab) => tab.path === shown) ? [...view.tabs, { at: `/open/${shown}`, path: shown, pinned: false }] : view.tabs
  const close = (path: string) => {
    const rest = tabs.filter((tab) => tab.path !== path)

    if (view.tabs.some((tab) => tab.path === path)) void call("/", "close", { path })
    if (parts[0] === "open" && decoded(parts.slice(1)) === path) navigate(rest.length ? `/open/${rest.at(-1)!.path}` : "/")
  }
  const crumbs: { label: string; to: string }[] = [{ label: "Explorer", to: "/" }]
  let title: ReactNode = null
  let body: ReactNode

  if (opened) {
    title = <Header.Title meta={opened.path.split("/").slice(0, -1).join("/") || undefined}>{opened.path.split("/").pop()}</Header.Title>
    body = <Reader path={opened.path} line={opened.line} tabs={tabs} onOpen={(path) => open(path)} onPin={(path) => open(path, true)} onClose={close} />
  } else if (parts[0] === "journal") {
    if (parts[1]) {
      crumbs.push({ label: "Journal", to: "/journal" })
      title = <Header.Title>#{parts[1]}</Header.Title>
      body = <ExplorationPage n={parts[1]} />
    } else {
      title = <Header.Title>Journal</Header.Title>
      body = <JournalPage />
    }
  } else if (parts[0] === "strokes") {
    if (parts[1]) {
      crumbs.push({ label: "Strokes", to: "/strokes" })
      title = <Header.Title>#{parts[1]}</Header.Title>
      body = <StrokePage n={parts[1]} />
    } else {
      title = <Header.Title>Strokes</Header.Title>
      body = <StrokesPage />
    }
  } else {
    crumbs.pop()
    title = <Header.Title>Explorer</Header.Title>
    body = <OverviewPage view={view} />
  }

  return (
    <Frame.Split
      id="explorer"
      side={side}
      defaultSize="28%"
      minSize="18%"
      maxSize="45%"
      sidebarTitle={view.project}
      sidebarLabel="Project tree"
      headerLabel="Explorer"
      sidebar={
        <TreeSidebar
          project={view.project}
          folds={folds}
          hidden={hidden}
          query={query}
          active={shown ?? null}
          inputRef={input}
          onFold={fold}
          onFoldAll={() => setFolds([])}
          onHidden={() => setHidden((was) => !was)}
          onQuery={setQuery}
          onOpen={open}
          onReveal={(path) => {
            setFolds((was) => unfolded(was, [...above(path), path]))
            setQuery("")
          }}
          onRefresh={() => void call("/", "refresh", {})}
        />
      }
      headerNav={
        <>
          {crumbs.map((crumb) => (
            <Header.Crumb key={crumb.to} label={crumb.label} onClick={() => navigate(crumb.to)} />
          ))}
          {title}
        </>
      }
      headerTools={<Header.Copy uri={`${address}${route === "/" ? "" : route}`} />}
    >
      <div key={opened ? "open" : route} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {body}
      </div>
    </Frame.Split>
  )
}
