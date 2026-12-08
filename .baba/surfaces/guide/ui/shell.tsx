// The shell's specimens: the horizontal rail (top and bottom, agent ownership badge, unread dot pulse, confirm close,
// broken tab), the floor popover and take-control banner, the desktop, connection alerts, and tab states.
import { useState, type ComponentType, type ReactNode } from "react"
import { BookOpenTextIcon, FlaskConicalIcon, ListTodoIcon, SettingsIcon, StickyNoteIcon } from "lucide-react"
import type { OwnerSnapshot, PastSummary } from "babavoss/core/index.ts"
import { Button } from "babavoss/kit/index.ts"
import { Overlay, PointedAlert, RefusedAlert, said } from "../../../../framework/shell/ui/connection.tsx"
import { FloorMenu, TakeControlPrompt } from "../../../../framework/shell/ui/floor.tsx"
import { Desktop, Foot } from "../../../../framework/shell/ui/home.tsx"
import type { HomeProps } from "../../../../framework/shell/ui/home.ts"
import { Logo } from "../../../../framework/shell/ui/mark.tsx"
import { Rail, RailEntry, type RailItem } from "../../../../framework/shell/ui/rail.tsx"
import { TabBroken, TabFailed, TabNoPage } from "../../../../framework/shell/ui/tabs.tsx"
import { standingOf } from "../../../../framework/shell/ui/turn.ts"
import type { Rail as Placed } from "../../../../framework/shell/settings/src/settings.ts"
import type { EntryOf } from "../src/catalogue.ts"
import { State, States } from "./frame.tsx"

const ICONS: Record<string, ReactNode> = {
  queue: <ListTodoIcon aria-hidden />,
  lab: <FlaskConicalIcon aria-hidden />,
  design: <BookOpenTextIcon aria-hidden />,
  notes: <StickyNoteIcon aria-hidden />,
  settings: <SettingsIcon aria-hidden />,
}
const STILL = standingOf({})

const Mark = ({ lost }: { lost?: string }) => (
  <span title={lost ?? STILL.said} className="grid size-7 place-items-center rounded-full bg-sidebar [--mark-diameter:--spacing(7)]">
    <Logo standing={STILL} lost={!!lost} />
  </span>
)

const SAMPLE_PAST: PastSummary = {
  head: 2,
  list: [
    { n: 0, by: "surface", ops: 0, t: Date.now() - 120_000 },
    { n: 1, by: "person", ops: 2, t: Date.now() - 60_000 },
    { n: 2, by: "agent", ops: 4, t: Date.now() - 10_000 },
  ],
}

const PLACES: { label: string; placed: Placed }[] = [
  { label: "top: leading Eyes, open tabs in order, trailing Home (+)", placed: { side: "top" } },
  { label: "bottom: the same, along the foot", placed: { side: "bottom" } },
]
const DIRECTION: Record<Placed["side"], string> = { top: "flex-col", bottom: "flex-col-reverse" }

function RailAt({ placed }: { placed: Placed }) {
  const [active, setActive] = useState("/queue")
  const [pulse, setPulse] = useState(0)
  const tabs: RailItem[] = [
    { id: "/queue", label: "Queue", icon: ICONS.queue, owner: "agent", pulse, close: () => {} },
    { id: "/tabs/5", label: "Lab", icon: ICONS.lab, unread: true, pulse, close: () => {} },
    { id: "/design", label: "Design", icon: ICONS.design, close: () => {} },
    { id: "/notes", label: "Notes", icon: ICONS.notes, mark: "broken", why: ["Broken"], close: () => {} },
    { id: "/tabs/9", label: "Settle the second channel's history and its dots", icon: ICONS.settings, close: () => {} },
  ]

  return (
    <div className={`flex h-56 w-full overflow-hidden rounded-lg border bg-background ${DIRECTION[placed.side]}`}>
      <Rail
        placed={placed}
        eyes={
          <FloorMenu
            placed={placed}
            standing={standingOf({ "/queue": { owner: "agent", since: 0, edits: 3 } })}
            animate
            active={active === "home" ? undefined : active}
            activeLabel={tabs.find((t) => t.id === active)?.label}
            owners={{ "/queue": { owner: "agent", since: 0, edits: 3 } }}
            past={SAMPLE_PAST}
            onOpen={() => {}}
            onTake={() => {}}
            onUndo={() => {}}
            onRedo={() => {}}
            onReset={() => {}}
            onGoto={() => {}}
            onJump={setActive}
            onSettings={() => {}}
          />
        }
        tabs={tabs}
        homeId="home"
        active={active}
        select={setActive}
      />
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-3 text-meta text-muted-foreground">
        <span>{active} is shown</span>
        <Button size="sm" variant="outline" onClick={() => setPulse((n) => n + 1)}>
          Pulse agent activity
        </Button>
      </div>
    </div>
  )
}

function RailSpecimen() {
  return (
    <States min={320}>
      {PLACES.map((p) => (
        <State key={p.label} label={p.label} bare>
          <RailAt placed={p.placed} />
        </State>
      ))}
      <State label="inline close confirmation: hover icon for ×, click for 3s Confirm" className="gap-2 bg-sidebar">
        <RailEntry item={{ id: "/queue", label: "Queue", icon: ICONS.queue, close: () => {} }} active confirming />
        <RailEntry item={{ id: "/lab", label: "Lab", icon: ICONS.lab, owner: "agent", close: () => {} }} active={false} />
        <RailEntry item={{ id: "/notes", label: "Notes", icon: ICONS.notes, unread: true, close: () => {} }} active={false} />
      </State>
    </States>
  )
}

function FloorSpecimen() {
  const cases: { label: string; owners: OwnerSnapshot; past?: PastSummary }[] = [
    { label: "your turn, with turn-level Undo / Redo / Reset", owners: {}, past: SAMPLE_PAST },
    { label: "agent editing, with Take control", owners: { "/queue": { owner: "agent", since: Date.now() - 8000, edits: 4 } }, past: { ...SAMPLE_PAST, open: { by: "agent", ops: 4 } } },
    { label: "you took control (agent paused until resume)", owners: { "/queue": { owner: "person", reclaimed: true, reclaimedAt: Date.now() } }, past: SAMPLE_PAST },
  ]

  return (
    <States min={280}>
      {cases.map((c) => (
        <State key={c.label} label={c.label} className="justify-center bg-sidebar">
          <FloorMenu
            placed={{ side: "top" }}
            standing={standingOf(c.owners)}
            animate
            active="/queue"
            activeLabel="Queue"
            owners={c.owners}
            past={c.past}
            onOpen={() => {}}
            onTake={() => {}}
            onUndo={() => {}}
            onRedo={() => {}}
            onReset={() => {}}
            onGoto={() => {}}
            onJump={() => {}}
            onSettings={() => {}}
          />
        </State>
      ))}
      <State label="inline Take-Control confirm banner when person acts on an agent-owned tab" wide className="relative block h-28 overflow-hidden p-0">
        <div className="p-3 pt-20 text-muted-foreground">The tab's content, unmoved under it.</div>
        <Overlay>
          <TakeControlPrompt label="Queue" edits={4} onConfirm={() => {}} onCancel={() => {}} />
        </Overlay>
      </State>
    </States>
  )
}

const DESKTOP: HomeProps = {
  title: "babavoss",
  surfaces: [
    { name: "queue", label: "Queue", description: "Track the session's work as issues. Use when work is asked for.", icon: ICONS.queue, open: () => {} },
    { name: "lab", label: "Lab", description: "Have an agent under test use a checkout. Use when checking a surface.", icon: ICONS.lab, open: () => {} },
    { name: "design", label: "Design", description: "Inspect what an agent is given. Use when baba's words change.", icon: ICONS.design, open: () => {} },
    { name: "settings", label: "Settings", description: "The person's settings. Use when they ask to change one.", icon: ICONS.settings, open: () => {} },
    { name: "notes", label: "Notes", description: "", icon: ICONS.notes, broken: "the notes surface does not load (src/surface.ts: Unexpected end of file)" },
  ],
  tabs: [
    { at: "/queue", surface: "queue", label: "Queue", go: () => {} },
    { at: "/tabs/5", surface: "lab", label: "Lab", go: () => {} },
    { at: "/tabs/4", surface: "lab", label: "Lab 4", go: () => {} },
  ],
  foot: <Foot facts={{ root: "babavoss", version: "0.87.1", session: "d437fdcb-0d70-40c0-b515-97ae0de7c265", update: undefined }} />,
}

function DesktopSpecimen() {
  return (
    <States>
      <State label="a surface each: open, two tabs, one that does not load; whose page this is at the foot" wide bare>
        <div className="flex h-80 w-full overflow-hidden rounded-lg border bg-background">
          <Desktop {...DESKTOP} />
        </div>
      </State>
    </States>
  )
}

function Connection() {
  const lost = said("lost", Infinity)!
  const connecting = said("connecting", Infinity)!

  return (
    <States min={220}>
      <State label={`${connecting.toLowerCase()}: the page never had its stream`} className="justify-center bg-sidebar">
        <Mark lost={connecting} />
      </State>
      <State label={`${lost.toLowerCase()}: it had it and lost it`} className="justify-center bg-sidebar">
        <Mark lost={lost} />
      </State>
      <State label="over the content: a refusal, and where the agent points while you are busy" wide className="relative block h-40 overflow-hidden p-0">
        <div className="p-3 pt-28 text-muted-foreground">The tab's content, unmoved under them.</div>
        <Overlay>
          <RefusedAlert reason="Lane 1 is delivering issue 4" dismiss={() => {}} />
          <PointedAlert label="Queue" route="/issues/7" go={() => {}} dismiss={() => {}} />
        </Overlay>
      </State>
      <State label="pointed to a long path: it wraps beside the buttons, never under them" wide className="relative block h-28 overflow-hidden p-0">
        <Overlay>
          <PointedAlert label="Queue" route="/narratives/release-hardening/issues/128/iterations/3/decisions/the-second-pass-on-the-lane-layout" go={() => {}} dismiss={() => {}} />
        </Overlay>
      </State>
    </States>
  )
}

function TabStates() {
  return (
    <States min={260}>
      <State label="broken" className="block p-0">
        <TabBroken why="its saved state does not load: Unexpected token" />
      </State>
      <State label="its page failed" className="block p-0">
        <TabFailed error="Cannot read properties of undefined (reading 'issues')" retry={() => {}} />
      </State>
      <State label="no page" className="block p-0">
        <TabNoPage surface="notes" />
      </State>
    </States>
  )
}

export const shell: Record<EntryOf<"shell">, ComponentType> = {
  rail: RailSpecimen,
  floor: FloorSpecimen,
  desktop: DesktopSpecimen,
  connection: Connection,
  "tab-states": TabStates,
}
