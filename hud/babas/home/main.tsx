// The bundled Baba Voss application browses the personal registry through its SDK grants.
import { useEffect, useMemo, useState } from "react"
import type { MouseEvent } from "react"
import { ArrowLeft, ArrowUpRight, RefreshCw, PanelLeft } from "lucide-react"
import { Button, cn, mount, update, useDescription, useFrame, useResource, voss } from "@voss/baba"
import { homeAddress } from "../../core/view-path.ts"
import { ViewPicker, viewMenu } from "../../ui/view-picker.tsx"
import { ProjectNavigation } from "../../ui/project-navigation.tsx"
import { AddProject } from "./add-project.tsx"
import { directory, selection, type Environment } from "../../core/directory.ts"

function ReleaseStatus() {
  const version = useResource(() => voss.host.read<string>("version"))
  const latest = useResource(() => voss.host.read<string>("updates"))
  return (
    <dl className="grid gap-px text-base">
      <div className="flex items-center justify-between gap-4 py-2">
        <dt className="text-muted-foreground">Host</dt>
        <dd className="min-w-0 truncate">{location.host}</dd>
      </div>
      <div className="flex items-center justify-between gap-4 py-2">
        <dt className="text-muted-foreground">Version</dt>
        <dd className="font-medium tabular-nums">{version.error ? "Unavailable" : version.data || "…"}</dd>
      </div>
      <div className="flex items-center justify-between gap-2 py-1">
        <dt className="text-muted-foreground">Updates</dt>
        <dd className="flex items-center gap-2 text-right">
          <span role="status">
            {latest.busy ? (
              "Checking…"
            ) : latest.error ? (
              "Couldn’t check for updates"
            ) : latest.data ? (
              <a
                href={"https://github.com/alanremarc/babavoss/releases/tag/v" + encodeURIComponent(latest.data)}
                className="inline-flex items-center gap-1 font-medium text-selection hover:underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                Version {latest.data} available <ArrowUpRight className="size-3.5" />
              </a>
            ) : (
              "No updates available"
            )}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-8 text-muted-foreground pointer-coarse:size-10"
            aria-label="Check for updates"
            hint="Check for updates"
            disabled={latest.busy}
            onClick={latest.refresh}
          >
            <RefreshCw className={latest.busy ? "animate-spin" : ""} />
          </Button>
        </dd>
      </div>
    </dl>
  )
}

function Home() {
  const frame = useFrame()
  const env = useResource(() => voss.host.read<Environment>("environment"))
  const selected = useMemo(() => env.data && selection(frame, env.data), [frame, env.data])
  const [width, setWidth] = useState(252)
  const [collapsed, setCollapsed] = useState(false)
  const limit = (value: number) => Math.max(200, Math.min(440, value, window.innerWidth * 0.48))
  useEffect(() => {
    void voss.storage
      .get<{ width: number; collapsed: boolean }>("sidebar")
      .then((value) => {
        if (value && Number.isFinite(value.width)) {
          setWidth(Math.min(440, Math.max(200, value.width)))
          setCollapsed(value.collapsed === true)
        }
      })
      .catch(() => {})
  }, [])
  function remember(size: number, hidden: boolean) {
    setWidth(size)
    setCollapsed(hidden)
    void voss.storage.set("sidebar", { width: size, collapsed: hidden }).catch(() => {})
  }
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState("")
  useEffect(() => {
    if (added && env.data && directory(env.data).some((place) => place.path === "/" + added)) {
      setAdded("")
      update({ project: added, scope: null, view: null })
    }
  }, [added, env.data])
  const [visit, setVisit] = useState(0)
  const [failure, setFailure] = useState("")
  const settings = frame.view === "settings"
  useDescription(frame, { title: selected?.title || "Home" })
  useEffect(() => {
    function resume() {
      setVisit((v) => v + 1)
      env.refresh()
    }
    window.addEventListener("voss:library", env.refresh)
    window.addEventListener("voss:resume", resume)
    return () => {
      window.removeEventListener("voss:library", env.refresh)
      window.removeEventListener("voss:resume", resume)
    }
  }, [env.refresh])
  useEffect(() => setFailure(""), [frame])

  const query = new URLSearchParams()
  if (typeof frame.project === "string") query.set("project", frame.project)
  if (frame.scope === "personal") query.set("scope", frame.scope)
  const home = homeAddress(query)
  query.set("view", "settings")
  function open(url: string) {
    void voss.open(url).catch(() => setFailure("View unavailable"))
  }
  function follow(e: MouseEvent) {
    if (e.defaultPrevented || !(e.target instanceof Element)) return
    const link = e.target.closest<HTMLAnchorElement>("a[href]")
    if (!link || link.target || link.origin !== location.origin) return
    e.preventDefault()
    if (e.button === 1 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
      window.open(link.href, "_blank", "noopener,noreferrer")
    else if (e.button === 0) open(link.pathname + link.search)
  }
  return (
    <main className="flex h-full flex-col p-2 sm:p-3" onClick={follow} onAuxClick={follow}>
      {env.error && (
        <p role="alert" className="flex items-center justify-between text-muted-foreground">
          Couldn’t load Home{" "}
          <Button variant="outline" onClick={env.refresh}>
            Retry
          </Button>
        </p>
      )}
      {failure && (
        <p role="alert" className="mb-3 text-destructive">
          {failure}
        </p>
      )}
      {selected?.error ? (
        <p role="alert" className="flex items-center justify-between text-muted-foreground">
          {selected.error}{" "}
          <Button asChild variant="outline">
            <a href="/">Show all</a>
          </Button>
        </p>
      ) : selected && env.data ? (
        <>
          {adding && (
            <AddProject
              projects={env.data.projects}
              close={() => setAdding(false)}
              done={(name) => {
                setAdding(false)
                setAdded(name)
                env.refresh()
              }}
            />
          )}
          <ViewPicker
            key={visit + ":" + selected.filter + ":" + settings}
            layout={(search, list, searching, clear) => (
              <div className="flex min-h-0 flex-1 flex-col gap-2 sm:flex-row sm:gap-0">
                <div
                  className={cn(
                    "flex min-w-0 shrink-0 items-center gap-1 sm:avatar-room sm:flex-col sm:items-stretch sm:gap-2 sm:rounded-2xl sm:px-2 sm:pt-2",
                    collapsed ? "sm:w-12" : "sm:w-[min(48vw,var(--rail))] sm:bg-muted/50"
                  )}
                  style={{ "--rail": width + "px" } as React.CSSProperties}
                >
                  <div className={cn("contents", collapsed && "sm:hidden")}>
                    <ProjectNavigation
                      places={selected.places}
                      filter={selected.filter}
                      add={() => setAdding(true)}
                      selected={settings && !searching}
                      settings={homeAddress(query)}
                      clear={clear}
                    />
                  </div>
                  <div className="flex min-w-0 flex-1 items-center gap-1 sm:order-first sm:flex-none">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="ml-0.5 hidden size-8 shrink-0 text-muted-foreground sm:flex"
                      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                      aria-expanded={!collapsed}
                      hint={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                      onClick={() => remember(width, !collapsed)}
                    >
                      <PanelLeft className="size-4" />
                    </Button>
                    <div className={cn("flex min-w-0 flex-1", collapsed && "sm:hidden")}>{search}</div>
                  </div>
                </div>
                {!collapsed && (
                  <div
                    role="separator"
                    aria-label="Resize sidebar"
                    aria-orientation="vertical"
                    tabIndex={0}
                    aria-valuemin={200}
                    aria-valuemax={440}
                    aria-valuenow={width}
                    className="group hidden w-3 shrink-0 touch-none cursor-col-resize items-center justify-center sm:flex"
                    onDoubleClick={() => remember(252, false)}
                    onPointerDown={(e) => {
                      if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId)
                    }}
                    onPointerMove={(e) => {
                      if (e.currentTarget.hasPointerCapture(e.pointerId))
                        setWidth(limit(e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left))
                    }}
                    onLostPointerCapture={() => remember(width, false)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                        e.preventDefault()
                        remember(limit(width + (e.key === "ArrowLeft" ? -12 : 12)), false)
                      }
                    }}
                  >
                    <span className="h-10 w-1 rounded-full bg-border opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                  </div>
                )}
                <div className="min-h-0 min-w-0 flex-1 px-1 pb-14 sm:p-2">
                  {settings && !searching ? (
                    <section className="pane h-full max-w-lg px-2.5">
                      <div className="flex h-8 items-center justify-between">
                        <h1 className="text-base font-semibold">Settings</h1>
                        <Button asChild variant="ghost" className="text-muted-foreground">
                          <a href={home}>
                            <ArrowLeft /> Home
                          </a>
                        </Button>
                      </div>
                      <ReleaseStatus />
                    </section>
                  ) : (
                    list
                  )}
                </div>
              </div>
            )}
            model={selected.global}
            readFolder={(path) => voss.host.read<string>("projectFolder", path)}
            places={selected.places}
            showProjects={!selected.filter}
            current={home}
            action={(op, url) => voss.host.write<void>(op, url)}
            viewActions={(target) =>
              viewMenu(target, home, (op) => {
                if (op === "open") open(target.url)
                else void voss.host.write(op, target.url).catch(() => setFailure("View action failed"))
              })
            }
          />
        </>
      ) : null}
    </main>
  )
}

mount(<Home />)
