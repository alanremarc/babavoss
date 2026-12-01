// The Canvas tab: a list of tracked and local HTML files beside the selected document.
import { ChevronDown, LayoutTemplateIcon } from "lucide-react"
import { Button, Popover, PopoverContent, PopoverTrigger, useNarrow, WorkbenchSidebar, workbenchSidebarRow } from "babavoss/kit/index.ts"
import { useConventions, useLive, useShell, useTab } from "babavoss/shell/ui/index.tsx"
import { useEffect, useRef, useState } from "react"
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

  if (error) return <p role="status" className="p-5 text-muted-foreground">{error}</p>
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
  const { route, navigate } = useTab()
  const [measure, narrow] = useNarrow(720)
  const [choosing, setChoosing] = useState(false)
  const rows = view?.canvases ?? []
  const selected = rows.find((row) => route === row.at || route.startsWith(`${row.at}/sections/`)) ?? rows[0]
  const section = selected && route.startsWith(`${selected.at}/sections/`) ? route.slice(selected.at.length + "/sections/".length) : undefined
  const list = (
    <div>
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
                    onClick={() => { navigate(row.at); setChoosing(false) }}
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
  )

  return (
    <div ref={measure} className="flex min-h-0 flex-1 flex-col bg-background">
      {narrow && rows.length > 0 && (
        <div className="flex h-sidebar-header shrink-0 items-center border-b px-2 side-right:justify-end">
          <Popover open={choosing} onOpenChange={setChoosing}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="text-muted-foreground">Canvases <ChevronDown aria-hidden /></Button>
            </PopoverTrigger>
            <PopoverContent aria-label="Choose a canvas" className="max-h-[min(50dvh,var(--radix-popover-content-available-height))] max-w-[85dvw] overflow-auto p-0">
              <nav aria-label="Canvases">{list}</nav>
            </PopoverContent>
          </Popover>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-row-reverse side-left:flex-row">
        {!narrow && rows.length > 0 && (
          <WorkbenchSidebar label="Canvases" title="Canvases" className="w-40 side-left:border-r side-right:border-l">{list}</WorkbenchSidebar>
        )}
        <div role="region" aria-label="Canvas preview" className="min-w-0 flex-1">
          {error || view?.broken ? (
            <p role="status" className="p-5 text-muted-foreground">{error ?? view?.broken}</p>
          ) : selected ? (
            <Document key={selected.at} row={selected} section={section} />
          ) : (
            <p className="p-5 text-muted-foreground">Add an HTML file to <code>canvases/</code> or <code>.local/canvases/</code>.</p>
          )}
        </div>
      </div>
    </div>
  )
}
