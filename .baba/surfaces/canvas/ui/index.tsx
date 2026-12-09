// The Canvas tab: a resizable, hideable FS-tree of tracked and local HTML files beside the selected document.
import { FileCode2Icon, LayoutTemplateIcon } from "lucide-react"
import {
  Alert,
  AlertDescription,
  WorkbenchAddress,
  WorkbenchEmpty,
  WorkbenchSplit,
  WorkbenchTree,
  WorkbenchTreeGroup,
  WorkbenchTreeItem,
  useSidebar,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import { useEffect, useRef } from "react"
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
        <WorkbenchTreeGroup key={folder.key} label={folder.name} depth={depth} storageKey={`canvas.${folder.key}`}>
          <FolderBranches node={folder} depth={depth + 1} selectedAt={selectedAt} onPick={onPick} />
        </WorkbenchTreeGroup>
      ))}
      {node.items.map(({ row, label }) => (
        <WorkbenchTreeItem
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
  const { hue, tint, vivid } = numbers
  const reduced = motion === "reduced"
  const ready = view !== undefined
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
        void call("/viewport", "viewport", {
          width: Math.min(el.clientWidth, 3840), height: Math.min(el.clientHeight, 2400), mode,
          scale: Math.round(scale * 100), reduced, theme, hue, tint, vivid,
        }).catch(() => {})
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

  if (error) {
    return (
      <div className="p-4">
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    )
  }
  if (!view) return null

  return (
    <iframe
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
  const sidebar = useSidebar("canvas", 640)
  const rows = view?.canvases ?? []
  const selected = rows.find((row) => route === row.at || route.startsWith(`${row.at}/sections/`)) ?? rows[0]
  const section = selected && route.startsWith(`${selected.at}/sections/`) ? route.slice(selected.at.length + "/sections/".length) : undefined
  const uri = selected ? `${address}${section ? `${selected.at}/sections/${section}` : selected.at}` : address
  const pick = (at: string) => {
    navigate(at)
    sidebar.close()
  }

  const tree = (
    <WorkbenchTree label="Canvases tree">
      {(["tracked", "local"] as const).map((source) => {
        const group = rows.filter((row) => row.source === source)

        if (!group.length) return null

        const root = buildTree(group, source)

        return (
          <WorkbenchTreeGroup
            key={source}
            label={source === "tracked" ? "canvases" : ".local/canvases"}
            storageKey={`canvas.${source}`}
            count={group.length}
          >
            <FolderBranches node={root} depth={1} selectedAt={selected?.at} onPick={pick} />
          </WorkbenchTreeGroup>
        )
      })}
    </WorkbenchTree>
  )

  return (
    <WorkbenchSplit
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={sidebar.open}
      onToggle={sidebar.toggle}
      onClose={sidebar.close}
      storageKey={sidebar.storageKey}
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
              <button
                type="button"
                className="min-w-0 truncate rounded-sm px-1 text-meta text-muted-foreground hover:text-foreground"
                onClick={() => navigate(selected.at)}
              >
                {selected.name.replaceAll("-", " ")}
              </button>
              <span aria-hidden className="text-meta text-muted-foreground/50">/</span>
              <span className="min-w-0 truncate px-1 font-mono text-body font-semibold">#{section}</span>
            </>
          ) : (
            <span className="min-w-0 truncate px-1 text-body font-semibold">{selected.name.replaceAll("-", " ")}</span>
          )
        ) : (
          <span className="min-w-0 truncate px-1 text-body font-semibold">Canvas</span>
        )
      }
      headerTools={<WorkbenchAddress uri={uri} />}
    >
      <div role="region" aria-label="Canvas preview" className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        {error || view?.broken ? (
          <div className="p-4">
            <Alert variant="destructive">
              <AlertDescription>{error ?? view?.broken}</AlertDescription>
            </Alert>
          </div>
        ) : selected ? (
          <Document key={selected.at} row={selected} section={section} />
        ) : (
          <WorkbenchEmpty>
            Add an HTML file to <code className="font-mono">canvases/</code> or <code className="font-mono">.local/canvases/</code>.
          </WorkbenchEmpty>
        )}
      </div>
    </WorkbenchSplit>
  )
}
