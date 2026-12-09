// The Canvas tab (`frame/split` = `sidebar/tree` + `header/bar` + `content/stage`): tracked and local HTML files.
import { FileCode2Icon, LayoutTemplateIcon } from "lucide-react"
import { Content, Frame, Header, Sidebar, useInspector } from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import { useEffect, useRef, useState } from "react"
import { documentOf, frameSandbox } from "../document.ts"
import type { Source } from "../src/files.ts"

export const icon = <LayoutTemplateIcon aria-hidden />

type Row = { at: string; source: Source; name: string; file: string }
type FolderNode = { name: string; key: string; folders: Map<string, FolderNode>; items: { row: Row; label: string }[] }

function buildTree(rows: Row[], prefix: string): FolderNode {
  const root: FolderNode = { name: "", key: prefix, folders: new Map(), items: [] }

  for (const row of rows) {
    const parts = row.name.split("/")
    const leaf = parts.pop()!
    let node = root

    for (const part of parts) {
      const key = `${node.key}/${part}`
      let child = node.folders.get(part)

      if (!child) {
        child = { name: part, key, folders: new Map(), items: [] }
        node.folders.set(part, child)
      }
      node = child
    }
    node.items.push({ row, label: leaf.replaceAll("-", " ") })
  }

  return root
}

function FolderBranches({
  node,
  depth,
  selectedAt,
  onPick,
}: {
  node: FolderNode
  depth: number
  selectedAt?: string
  onPick: (at: string) => void
}) {
  return (
    <>
      {[...node.folders.values()].map((folder) => (
        <Sidebar.Group key={folder.key} label={folder.name} depth={depth} storageKey={`canvas.${folder.key}`}>
          <FolderBranches node={folder} depth={depth + 1} selectedAt={selectedAt} onPick={onPick} />
        </Sidebar.Group>
      ))}
      {node.items.map(({ row, label }) => (
        <Sidebar.Item
          key={row.at}
          depth={depth}
          title={row.file}
          active={row.at === selectedAt}
          icon={<FileCode2Icon aria-hidden className="size-glyph shrink-0 opacity-70" />}
          label={label}
          onClick={() => onPick(row.at)}
        />
      ))}
    </>
  )
}

function Document({ row, section }: { row: Row; section?: string }) {
  const { view, error } = useLive<Row & { html: string }>(row.at)
  const { mode, scale, motion } = useConventions()
  const { appearance: { theme, numbers } } = useShell()
  const { active, call } = useTab()
  const frame = useRef<HTMLIFrameElement>(null)
  const [reloadSeq, setReloadSeq] = useState(0)
  const { hue, tint, vivid } = numbers
  const reduced = motion === "reduced"
  const ready = view !== undefined

  useInspector(
    view
      ? {
          id: "document",
          name: "Canvas Document",
          slot: "content/stage",
          summary: `${row.source} HTML canvas · ${row.file}`,
          facts: {
            file: row.file,
            source: row.source,
            mode,
            theme,
            ...(section && { section: `#${section}` }),
          },
          handles: ["viewport"],
          controls: [
            { id: "scroll-top", kind: "action", label: "Scroll top" },
            { id: "reload", kind: "action", label: "Reload" },
          ],
          element: frame.current,
        }
      : undefined,
    (controlId) => {
      if (controlId === "scroll-top") frame.current?.contentDocument?.documentElement.scrollTo(0, 0)
      else if (controlId === "reload") setReloadSeq((n) => n + 1)
    }
  )
  const showSection = () => {
    const doc = frame.current?.contentDocument

    doc?.querySelector("[data-canvas-target]")?.removeAttribute("data-canvas-target")
    const target = section && doc?.getElementById(section)

    if (target) {
      target.setAttribute("data-canvas-target", "")
      target.scrollIntoView()
    }
    else doc?.documentElement.scrollTo(0, 0)
  }

  useEffect(showSection, [section])
  useEffect(() => {
    const el = frame.current

    if (!active || !el) return

    let pending: ReturnType<typeof setTimeout>
    const measure = () => {
      clearTimeout(pending)
      pending = setTimeout(() => {
        if (document.visibilityState !== "visible" || !el.clientWidth || !el.clientHeight) return
        void call(
          "/viewport",
          "viewport",
          {
            width: Math.min(el.clientWidth, 3840),
            height: Math.min(el.clientHeight, 2400),
            mode,
            scale: Math.round(scale * 100),
            reduced,
            theme,
            hue,
            tint,
            vivid,
          },
          { quiet: true },
        ).catch(() => {})
      }, 120)
    }
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(el)
    document.addEventListener("visibilitychange", measure)

    return () => {
      clearTimeout(pending)
      observer.disconnect()
      document.removeEventListener("visibilitychange", measure)
    }
  }, [active, call, ready, section, mode, scale, reduced, theme, hue, tint, vivid])

  if (error) return <Content.Error title="Could not load canvas" message={error} />
  if (!view) return null

  return (
    <iframe
      key={reloadSeq}
      ref={frame}
      className="block h-full w-full border-0"
      title={row.name.replaceAll("-", " ")}
      sandbox={frameSandbox}
      referrerPolicy="no-referrer"
      srcDoc={documentOf(view.html, { mode, scale: Math.round(scale * 100), reduced, theme: theme === "dynamic" ? numbers : theme })}
      onLoad={showSection}
    />
  )
}

export default function Canvas() {
  const { view, error } = useLive<{ canvases: Row[]; broken?: string }>("/")
  const { address, route, navigate } = useTab()
  const { side } = useConventions()
  const rows = view?.canvases ?? []
  const selected = rows.find((row) => route === row.at || route.startsWith(`${row.at}/sections/`)) ?? rows[0]
  const section = selected && route.startsWith(`${selected.at}/sections/`) ? route.slice(selected.at.length + "/sections/".length) : undefined
  const uri = selected ? `${address}${section ? `${selected.at}/sections/${section}` : selected.at}` : address
  const trackedCount = rows.filter((row) => row.source === "tracked").length
  const localCount = rows.length - trackedCount

  useInspector(
    rows.length > 0
      ? {
          id: "folder-branches",
          name: "Canvas Tree",
          slot: "sidebar/tree",
          summary: `${rows.length} HTML file${rows.length === 1 ? "" : "s"} (${trackedCount} tracked, ${localCount} local)`,
          facts: {
            active: selected?.name ?? "none",
            tracked: trackedCount,
            local: localCount,
          },
        }
      : undefined
  )

  const tree = (
    <Sidebar.Tree label="Canvases tree">
      {(["tracked", "local"] as const).map((source) => {
        const group = rows.filter((row) => row.source === source)

        if (!group.length) return null

        const root = buildTree(group, source)

        return (
          <Sidebar.Group
            key={source}
            label={source === "tracked" ? "canvases" : ".local/canvases"}
            storageKey={`canvas.${source}`}
            count={group.length}
          >
            <FolderBranches node={root} depth={1} selectedAt={selected?.at} onPick={navigate} />
          </Sidebar.Group>
        )
      })}
    </Sidebar.Tree>
  )

  return (
    <Frame.Split
      id="canvas"
      hasSidebar={rows.length > 0}
      side={side}
      defaultSize="22%"
      minSize="15%"
      maxSize="40%"
      sidebarLabel="Canvases"
      sidebarTitle="Canvases"
      sidebar={tree}
      headerLabel="Canvas"
      headerNav={
        selected ? (
          section ? (
            <>
              <Header.Crumb label={selected.name.replaceAll("-", " ")} onClick={() => navigate(selected.at)} />
              <Header.Title className="font-mono">#{section}</Header.Title>
            </>
          ) : (
            <Header.Title>{selected.name.replaceAll("-", " ")}</Header.Title>
          )
        ) : (
          <Header.Title>Canvas</Header.Title>
        )
      }
      headerTools={<Header.Copy uri={uri} />}
    >
      <Content.Stage label="Canvas preview">
        {error || view?.broken ? (
          <Content.Error title="Canvas unavailable" message={error ?? view?.broken} />
        ) : selected ? (
          <Document key={selected.at} row={selected} section={section} />
        ) : (
          <Content.Empty>
            Add an HTML file to <code className="font-mono">canvases/</code> or <code className="font-mono">.local/canvases/</code>.
          </Content.Empty>
        )}
      </Content.Stage>
    </Frame.Split>
  )
}
