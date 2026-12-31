// The bundled Baba Voss application browses the personal registry through its SDK grants.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import type { MouseEvent } from "react"
import { ArrowUpRight, GitBranch, RefreshCw } from "lucide-react"
import {
  Button,
  Column,
  Document,
  List,
  mount,
  notify,
  Outline,
  Split,
  update,
  useFrame,
  useResource,
  voss,
} from "voss"
import type { SplitLevel } from "voss"
import { homeAddress } from "../../core/view-path.ts"
import { useViewPicker, viewMenu } from "../../ui/view-picker.tsx"
import { ProjectChooser, ProjectList, ProjectPath } from "../../ui/project-navigation.tsx"
import { AddProject } from "./add-project.tsx"
import { directory, selection, type Environment } from "../../core/directory.ts"

function ReleaseStatus() {
  const version = useResource(() => voss.host.read<string>("version"))
  const latest = useResource(() => voss.host.read<string>("updates"))
  return (
    <dl className="grid gap-px px-2.5 text-base">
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

type Instance = { machine: string; origin: string }

/** The instances on the person's other machines. Each is a link to another address. */
function OtherInstances() {
  const others = useResource(() => voss.host.read<Instance[]>("instances"))
  if (!others.data?.length) return null
  return (
    <section aria-labelledby="other-instances" className="mt-6 grid gap-px px-2.5 text-base">
      <h2 id="other-instances" className="py-2 font-medium">
        Voss on your other machines
      </h2>
      <ul className="grid gap-px">
        {others.data.map((other) => (
          <li key={other.origin} className="flex items-center justify-between gap-4 py-2">
            <span className="text-muted-foreground">{other.machine}</span>
            <a
              href={other.origin + "/"}
              className="inline-flex min-w-0 items-center gap-1 font-medium text-selection hover:underline"
            >
              <span className="truncate">{new URL(other.origin).host}</span>
              <ArrowUpRight className="size-3.5 shrink-0" />
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Home() {
  const frame = useFrame()
  const env = useResource(() => voss.host.read<Environment>("environment"))
  const selected = useMemo(() => env.data && selection(frame, env.data), [frame, env.data])
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState("")
  useEffect(() => {
    if (added && env.data && directory(env.data).some((place) => place.path === "/" + added)) {
      setAdded("")
      update({ project: added, scope: null, view: null })
    }
  }, [added, env.data])
  const [visit, setVisit] = useState(0)
  const settings = frame.view === "settings"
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

  const query = new URLSearchParams()
  if (typeof frame.project === "string") query.set("project", frame.project)
  if (frame.scope === "personal") query.set("scope", frame.scope)
  const home = homeAddress(query)
  query.set("view", "settings")
  function open(url: string) {
    void voss.open(url).catch(() => notify({ text: "View unavailable", tone: "danger" }))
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
    <div className="h-full bg-well" onClick={follow} onAuxClick={follow}>
      {adding && env.data && (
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
      {selected && !selected.error ? (
        <Places
          at={selected}
          visit={visit}
          home={home}
          settings={homeAddress(query)}
          inSettings={settings}
          add={() => setAdding(true)}
          open={open}
        />
      ) : (
        (selected || env.error) && (
          <Column
            levels={[
              {
                show: () => ({
                  title: "Home",
                  reads: env,
                  work: selected && (
                    <Document>
                      <div role="alert" className="flex items-center justify-between px-2.5 text-muted-foreground">
                        {selected.error}
                        <Button asChild variant="outline">
                          <a href="/">Show all</a>
                        </Button>
                      </div>
                    </Document>
                  ),
                }),
              },
            ]}
          />
        )
      )}
    </div>
  )
}

type Place = Exclude<ReturnType<typeof selection>, { error: string }>
/** Where the page has room for a side. Below that the projects are behind a button beside the search. */
const room = matchMedia("(min-width: 720px)")
const useRoom = () =>
  useSyncExternalStore(
    (draw) => (room.addEventListener("change", draw), () => room.removeEventListener("change", draw)),
    () => room.matches
  )

/** The projects at the side and the babas of the chosen one on the sheet. */
function Places({
  at,
  visit,
  home,
  settings,
  inSettings,
  add,
  open,
}: {
  at: Place
  visit: number
  home: string
  settings: string
  inSettings: boolean
  add: () => void
  open: (url: string) => void
}) {
  const roomy = useRoom()
  const picker = useViewPicker({
    model: at.global,
    places: at.places,
    showProjects: !at.filter,
    current: home,
    visit: [visit, at.filter, inSettings].join(":"),
    action: (op, url) => voss.host.write<void>(op, url),
    viewActions: (target) =>
      viewMenu(target, home, (op) => {
        if (op === "open") open(target.url)
        else void voss.host.write(op, target.url).catch(() => notify({ text: "View action failed", tone: "danger" }))
      }),
  })
  const place = at.places.find((p) => p.filter === at.filter)!
  const projects = {
    places: at.places,
    filter: at.filter,
    add,
    selected: inSettings && !picker.searching,
    settings,
    clear: picker.clear,
  }
  const top = !roomy && (
    <div className="-mx-2.5 flex items-center gap-1">
      <ProjectChooser {...projects} />
      {picker.search}
    </div>
  )
  const work = <List top={top}>{picker.list}</List>
  const branch = place.tree?.branch
  const levels: SplitLevel[] = [
    {
      fields: ["project", "scope"],
      // The settings are a row of the side like the places. Without one they lead back.
      open: !(roomy && projects.selected),
      show: () => ({
        title: picker.searching ? "Search results" : place.tree?.key ? place.project + " / " + place.name : place.name,
        name: at.filter ? place.name : "Home",
        detail: place.project && !picker.searching && (
          <div className="flex min-w-0 items-center gap-3">
            {branch && (
              <span className="flex max-w-1/2 shrink-0 items-center gap-1.5" title={branch}>
                <GitBranch className="size-3.5 shrink-0" />
                <span className="truncate">{branch}</span>
              </span>
            )}
            <ProjectPath
              key={place.path}
              path={place.path}
              readFolder={(path) => voss.host.read<string>("projectFolder", path)}
            />
          </div>
        ),
        work,
      }),
    },
    {
      open: !!picker.scope,
      close: picker.clear,
      show: () => ({ title: picker.scope!.title, name: at.filter ? place.name : "Home", work }),
    },
    {
      fields: ["view"],
      open: projects.selected,
      show: () => ({
        title: "Settings",
        work: (
          <Document>
            <ReleaseStatus />
            <OtherInstances />
          </Document>
        ),
      }),
    },
  ]
  if (roomy)
    levels.unshift({
      show: () => ({
        title: "Home",
        side: (
          <Outline top={picker.search}>
            <ProjectList {...projects} />
          </Outline>
        ),
      }),
    })
  return <Split levels={levels} />
}

mount(<Home />)
