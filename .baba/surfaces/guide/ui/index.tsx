// The guide's page: the groups and their specimens in a resizable, hideable sidebar at the side the person prefers,
// with the selected group shown beside it, each specimen the framework's real component drawn with sample data in its
// states. Where the page is, the group and the specimen, is the tab's route, /GROUP/ENTRY, so the agent's pointing and
// a refresh land on it; scrolling marks the specimen in view on the sidebar without moving the route. What each
// specimen draws is in the group's own module.
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react"
import { PanelLeftIcon, PanelRightIcon, SwatchBookIcon } from "lucide-react"
import {
  Button,
  cn,
  WorkbenchAddress,
  WorkbenchSidebar,
  WorkbenchSpacer,
  WorkbenchSplit,
  WorkbenchToolbar,
  useSidebar,
  workbenchSidebarRow,
} from "babavoss/kit/index.ts"
import { useConventions, useLive, useTab } from "babavoss/shell/ui/index.tsx"
import type { EntryOf, GroupId } from "../src/catalogue.ts"
import { Specimen } from "./frame.tsx"
import { foundations } from "./foundations.tsx"
import { primitives } from "./primitives.tsx"
import { shell } from "./shell.tsx"

export const icon = <SwatchBookIcon aria-hidden />

/** What each specimen draws, by group and entry: every entry of the catalogue has one. */
const DRAWN: { [G in GroupId]: Record<EntryOf<G>, ComponentType> } = { foundations, primitives, shell }

type Row = { at: string; title: string; states: string[] }
type Root = { groups: { at: string; title: string; about: string; specimens: number }[]; specimens: Row[] }
type Shown = { title: string; about: string; sections: { title: string; specimens: (Row & { files: string[] })[] }[] }

const idOf = (at: string) => `specimen${at.replaceAll("/", "-")}`

export default function Guide() {
  const { view: root } = useLive<Root>("/")
  const { address, route, navigate } = useTab()
  const { side } = useConventions()
  const sidebar = useSidebar(640)
  const [, named, entry] = route.split("/")
  const group = root!.groups.find((g) => g.at === `/${named}`) ?? root!.groups[0]!
  const { view: shown } = useLive<Shown>(group.at)
  const main = useRef<HTMLElement>(null)
  const [inView, setInView] = useState<string>()
  const draw = DRAWN[group.at.slice(1) as GroupId] as Record<string, ComponentType>
  const ToggleIcon = side === "right" ? PanelRightIcon : PanelLeftIcon
  const uri = `${address}${entry ? `${group.at}/${entry}` : group.at}`

  // The route's specimen is brought into view; a group alone, its top. Again a moment later, once what mounts with the
  // group has settled its size.
  useLayoutEffect(() => {
    const place = () => {
      const target = entry ? document.getElementById(idOf(`${group.at}/${entry}`)) : null
      const box = main.current

      // The content scrolls, never the page around it, which the rail stands beside.
      if (box) box.scrollTop = target ? target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 12 : 0
      document.scrollingElement?.scrollTo({ top: 0 })
    }
    const later = setTimeout(place, 80)

    place()

    return () => clearTimeout(later)
  }, [group.at, entry, shown])

  // The specimen nearest the top of the content is the one marked in the sidebar.
  useEffect(() => {
    const sections = [...(main.current?.querySelectorAll<HTMLElement>("section[id^=specimen]") ?? [])]
    const seen = new Map<string, boolean>()
    const observer = new IntersectionObserver(
      (changes) => {
        for (const c of changes) seen.set(c.target.id, c.isIntersecting)
        setInView(sections.find((s) => seen.get(s.id))?.id)
      },
      { root: main.current, rootMargin: "0px 0px -60% 0px" }
    )

    for (const s of sections) observer.observe(s)

    return () => observer.disconnect()
  }, [shown])

  const nav = (
    <WorkbenchSidebar label="Specimens" title="Guide" className="h-full">
      <div className="py-1">
        {root!.groups.map((g) => {
          const open = g.at === group.at

          return (
            <div key={g.at} className="flex flex-col">
              <button
                type="button"
                aria-current={open && !entry ? "page" : undefined}
                className={cn(workbenchSidebarRow, "justify-between", open && "text-foreground")}
                onClick={() => {
                  navigate(g.at)
                  if (open) sidebar.close()
                }}
              >
                <span className="truncate">{g.title}</span>
                <span className="font-mono text-meta font-normal text-muted-foreground/70 tabular-nums">{g.specimens}</span>
              </button>
              {open &&
                root!.specimens
                  .filter((s) => s.at.startsWith(`${g.at}/`))
                  .map((s) => (
                    <button
                      key={s.at}
                      type="button"
                      aria-current={idOf(s.at) === inView ? "true" : undefined}
                      className={cn(workbenchSidebarRow, "pl-6")}
                      onClick={() => {
                        navigate(s.at)
                        sidebar.close()
                      }}
                    >
                      <span className="truncate">{s.title}</span>
                    </button>
                  ))}
            </div>
          )
        })}
      </div>
    </WorkbenchSidebar>
  )

  return (
    <WorkbenchSplit
      containerRef={sidebar.ref}
      narrow={sidebar.narrow}
      open={sidebar.open}
      onClose={sidebar.close}
      side={side}
      defaultSize="24%"
      minSize="16%"
      maxSize="40%"
      sidebar={nav}
    >
      <WorkbenchToolbar label="Guide">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-pressed={sidebar.open}
          aria-label={sidebar.open ? "Hide specimens" : "Show specimens"}
          onClick={sidebar.toggle}
        >
          <ToggleIcon />
        </Button>
        <h1 className="min-w-0 truncate px-1 text-body font-semibold">{shown?.title ?? group.title}</h1>
        {shown?.about && <span className="hidden min-w-0 truncate text-meta text-muted-foreground sm:inline">{shown.about}</span>}
        <WorkbenchSpacer />
        <WorkbenchAddress uri={uri} />
      </WorkbenchToolbar>
      <main ref={main} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-5xl flex-col gap-6 px-4 pt-4 pb-24 sm:px-6">
          {shown?.about && <p className="text-meta text-muted-foreground sm:hidden">{shown.about}</p>}
          {shown?.sections.map((section) => (
            <div key={section.title} className="flex flex-col gap-4">
              {shown.sections.length > 1 && <h2 className="text-meta font-medium tracking-wide text-muted-foreground uppercase">{section.title}</h2>}
              {section.specimens.map((s) => {
                const Drawn = draw[s.at.split("/")[2]!]

                return (
                  <Specimen key={s.at} id={idOf(s.at)} title={s.title} files={s.files}>
                    {Drawn ? <Drawn /> : null}
                  </Specimen>
                )
              })}
            </div>
          ))}
        </div>
      </main>
    </WorkbenchSplit>
  )
}
