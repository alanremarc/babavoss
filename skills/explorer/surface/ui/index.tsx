// Explorer's page. The route is the magnification: `/` the tree and what stands over it, `/open/PATH` one file,
// `/journal` and `/journal/N` the questions asked and one of them, `/strokes` and `/strokes/N` the plans, `/maps/...` a
// change as a story. The tree is always beside the page (the map brings its own story instead), its rows carrying the
// three quiet marks; crumbs back out. When the agent opens a file on the person's pane, the page follows it there.
import { useEffect, useRef, type ReactNode } from "react"
import { Content, Frame, Header } from "babavoss/kit"
import { useConventions, useLive, useTab } from "babavoss/ui"
import { MapPage } from "./map.tsx"
import { ExplorationPage, JournalPage, OverviewPage, StrokePage, StrokesPage } from "./memory.tsx"
import { Reader } from "./reader.tsx"
import { atLine } from "./rows.ts"
import { TreeSidebar } from "./tree.tsx"
import type { Overview, Tree } from "./types.ts"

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
  const { view: tree } = useLive<Tree>("/~tree")
  const input = useRef<HTMLInputElement>(null)
  const parts = route.split("/").filter(Boolean)
  const active = view?.tabs.find((tab) => tab.active)?.path ?? null
  const followed = useRef<string | null | undefined>(undefined)

  const opened = parts[0] === "open" ? atLine(decoded(parts.slice(1))) : undefined
  const shown = opened?.path

  // The page follows a file the agent opens on the person's pane; the file already open when the page loads stays where the route says.
  useEffect(() => {
    if (!view) return
    if (followed.current !== undefined && active && active !== followed.current && active !== shown) navigate(`/open/${active}`)
    followed.current = active
  }, [view, active, shown, navigate])
  // A file reached by its address (a piece, a link, a pointer) takes a tab, as one opened from the tree does.
  const tabbed = useRef("")

  useEffect(() => {
    if (!view || !shown || tabbed.current === shown || view.tabs.some((tab) => tab.path === shown)) return
    tabbed.current = shown
    void call("/", "open", { path: shown }, { quiet: true })
  }, [view, shown, call])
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
  if (!view || !tree) return null
  if (parts[0] === "maps") return <MapPage parts={parts.slice(1)} />

  const open = (path: string, pin = false) => {
    void call("/", pin ? "pin" : "open", { path })
    navigate(`/open/${path}`)
  }
  const fold = (path: string) => void call("/", "fold", { path })
  const close = (path: string) => {
    const rest = view.tabs.filter((tab) => tab.path !== path)

    void call("/", "close", { path })
    if (parts[0] === "open" && decoded(parts.slice(1)) === path) navigate(rest.length ? `/open/${rest.at(-1)!.path}` : "/")
  }
  const crumbs: { label: string; to: string }[] = [{ label: "Explorer", to: "/" }]
  let title: ReactNode = null
  let body: ReactNode

  if (opened) {
    title = <Header.Title meta={opened.path.split("/").slice(0, -1).join("/") || undefined}>{opened.path.split("/").pop()}</Header.Title>
    body = <Reader path={opened.path} line={opened.line} tabs={view.tabs} onOpen={(path) => open(path)} onPin={(path) => open(path, true)} onClose={close} />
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
          tree={tree}
          search={view.found}
          active={opened?.path ?? active}
          inputRef={input}
          onFold={fold}
          onOpen={open}
          onReveal={(path) => void call("/", "open", { path })}
          onHidden={() => void call("/", "hidden", {})}
          onRefresh={() => void call("/", "refresh", {})}
          onSearch={(query) => void call("/", "search", { query })}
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
