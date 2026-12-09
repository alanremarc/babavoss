// The Canvas tab: a resizable, hideable list of tracked and local HTML files beside the selected document.
import { LayoutTemplateIcon, PanelLeftIcon, PanelRightIcon } from "lucide-react"
import {
  Alert,
  AlertDescription,
  Button,
  WorkbenchAddress,
  WorkbenchEmpty,
  WorkbenchSidebar,
  WorkbenchSpacer,
  WorkbenchSplit,
  WorkbenchToolbar,
  useSidebar,
  workbenchSidebarRow,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import { useEffect, useRef } from "react"
import { documentOf, frameSandbox } from "../document.ts"
import type { Source } from "../src/files.ts"

export const icon = <LayoutTemplateIcon aria-hidden />

type Row = { at: string; source: Source; name: string; file: string }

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
  const sidebar = useSidebar(640)
  const rows = view?.canvases ?? []
  const selected = rows.find((row) => route === row.at || route.startsWith(`${row.at}/sections/`)) ?? rows[0]
  const section = selected && route.startsWith(`${selected.at}/sections/`) ? route.slice(selected.at.length + "/sections/".length) : undefined
  const uri = selected ? `${address}${section ? `${selected.at}/sections/${section}` : selected.at}` : address
  const ToggleIcon = side === "right" ? PanelRightIcon : PanelLeftIcon
  const hasList = rows.length > 0

  const nav = (
    <WorkbenchSidebar label="Canvases" title="Canvases" className="h-full">
      <div className="py-1">
        {(["tracked", "local"] as const).map((source) => {
          const group = rows.filter((row) => row.source === source)

          if (!group.length) return null

          return (
            <section key={source}>
              <h2 className="flex h-row items-center px-3 text-meta text-muted-foreground">{source === "tracked" ? "Tracked" : "Local"}</h2>
              <ul>
                {group.map((row) => (
                  <li key={row.at}>
                    <button
                      type="button"
                      title={row.file}
                      aria-current={row.at === selected?.at ? "page" : undefined}
                      className={workbenchSidebarRow}
                      onClick={() => {
                        navigate(row.at)
                        sidebar.close()
                      }}
                    >
                      <span className="truncate">{row.name.replaceAll("-", " ")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </WorkbenchSidebar>
  )

  return (
    <WorkbenchSplit
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={hasList && sidebar.open}
      onClose={sidebar.close}
      side={side}
      defaultSize="22%"
      minSize="15%"
      maxSize="40%"
      sidebar={nav}
    >
      <WorkbenchToolbar label="Canvas">
        {hasList && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-pressed={sidebar.open}
            aria-label={sidebar.open ? "Hide canvases" : "Show canvases"}
            onClick={sidebar.toggle}
          >
            <ToggleIcon />
          </Button>
        )}
        <span className="min-w-0 truncate px-1 text-body font-semibold">
          {selected ? selected.name.replaceAll("-", " ") : "Canvas"}
        </span>
        {section && <span className="min-w-0 truncate font-mono text-meta text-muted-foreground">#{section}</span>}
        <WorkbenchSpacer />
        {selected && <span className="hidden px-1 text-meta text-muted-foreground sm:inline">{selected.source}</span>}
        <WorkbenchAddress uri={uri} />
      </WorkbenchToolbar>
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
