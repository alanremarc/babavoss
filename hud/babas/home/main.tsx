// The bundled Baba Voss application browses the personal registry through its SDK grants.
import { useEffect, useMemo, useState } from "react"
import type { MouseEvent } from "react"
import { ArrowLeft, ArrowUpRight, RefreshCw, Settings } from "lucide-react"
import { Button, VossMark, cn, mount, update, useDescription, useFrame, useResource, voss } from "@voss/baba"
import { homeAddress } from "../../core/view-path.ts"
import { ViewPicker, viewMenu } from "../../ui/view-picker.tsx"
import { Projects } from "./projects.tsx"
import { selection, type Environment } from "./environment.ts"

function ReleaseStatus() {
  const version = useResource(() => voss.host.read<string>("version"))
  const latest = useResource(() => voss.host.read<string>("updates"))
  return (
    <dl className="divide-y divide-border-subtle text-base">
      <div className="flex items-center justify-between gap-4 py-4">
        <dt className="text-muted-foreground">Host</dt>
        <dd className="min-w-0 truncate">{location.host}</dd>
      </div>
      <div className="flex items-center justify-between gap-4 py-4">
        <dt className="text-muted-foreground">Version</dt>
        <dd className="font-medium tabular-nums">{version.error ? "Unavailable" : version.data || "…"}</dd>
      </div>
      <div className="flex items-center justify-between gap-2 py-3">
        <dt className="text-muted-foreground">Updates</dt>
        <dd className="flex items-center gap-2 text-right">
          <span role="status">
            {latest.busy ? "Checking…" : latest.error ? "Couldn’t check for updates" : latest.data ? (
              <a
                href={"https://github.com/alanremarc/babavoss/releases/tag/v" + encodeURIComponent(latest.data)}
                className="inline-flex items-center gap-1 font-medium text-selection hover:underline"
                target="_blank"
                rel="noopener noreferrer"
              >
                Version {latest.data} available <ArrowUpRight className="size-3.5" />
              </a>
            ) : "No updates available"}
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
  const [added, setAdded] = useState("")
  useEffect(() => {
    if (added && env.data && Object.hasOwn(env.data.projects, added)) {
      setAdded("")
      update({ project: added, scope: null })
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
    <main className="h-full px-4 sm:px-7" onClick={follow} onAuxClick={follow}>
      <div className={cn(
        "mx-auto flex h-full flex-col pt-[clamp(1rem,8dvh,6rem)] pb-16",
        settings ? "pane max-w-[480px]" : "max-w-[840px]"
      )}>
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3 sm:mb-8">
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-[-0.045em]">
            <VossMark className="size-8" />
            {settings ? "Settings" : "Baba Voss"}
          </h1>
          <Button asChild variant="ghost" className="h-9 gap-1.5 rounded-lg text-muted-foreground pointer-coarse:h-11">
            {settings ? (
              <a href={home}><ArrowLeft /> Home</a>
            ) : (
              <a href={homeAddress(query)}><Settings /> Settings</a>
            )}
          </Button>
        </div>
        {env.error && (
          <p role="alert" className="flex items-center justify-between text-muted-foreground">
            Couldn’t load Home <Button variant="outline" onClick={env.refresh}>Retry</Button>
          </p>
        )}
        {failure && <p role="alert" className="mb-3 text-destructive">{failure}</p>}
        {selected?.error ? (
          <p role="alert" className="flex items-center justify-between text-muted-foreground">
            {selected.error} <Button asChild variant="outline"><a href="/">Show all</a></Button>
          </p>
        ) : settings && selected ? (
          <ReleaseStatus />
        ) : selected && env.data ? (
          <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-2 sm:grid-cols-[minmax(186px,29%)_minmax(0,1fr)] sm:grid-rows-1 sm:gap-8 lg:gap-12">
            <Projects
              env={env.data}
              filter={selected.filter}
              onAdded={(name) => {
                setAdded(name)
                env.refresh()
              }}
            />
            <ViewPicker
              key={visit + ":" + selected.filter}
              model={selected.model}
              showProjects={!selected.filter}
              current={home}
              action={(op, url) => voss.host.write<void>(op, url)}
              viewActions={(target) => viewMenu(target, home, (op) => {
                if (op === "open") open(target.url)
                else void voss.host.write(op, target.url).catch(() => setFailure("View action failed"))
              })}
            />
          </div>
        ) : null}
      </div>
    </main>
  )
}

mount(<Home />)
