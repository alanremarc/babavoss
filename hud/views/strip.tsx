// The strip above everything: which program is open, where it works, and one click to its neighbors

import { useState } from "react"
import type { MouseEvent, ReactNode } from "react"
import {
  ChevronDownIcon,
  CopyIcon,
  CopyPlusIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  LayoutGridIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  Trash2Icon,
  UndoIcon,
  XIcon,
} from "lucide-react"
import type { SessionSummary, SkillSummary } from "../contracts/index.ts"
import { programsAt, sessionsAt } from "../core/launcher.ts"
import { placeText } from "../core/places.ts"
import type { Place } from "../core/places.ts"
import type { HudRoute } from "../core/routes.ts"
import { lastUsed, titleOf, troubleOf } from "../core/sessions.ts"
import { cn } from "../ui/cn.ts"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu.tsx"
import { useHud } from "./context.ts"
import { focusHome } from "./home.tsx"
import { PlaceMark, PlaceName, RouteLink, SessionAvatar, SessionName, UnseenDot } from "./marks.tsx"
import { hasScreen, focusScreen } from "./screen-frame.tsx"

const CONTROL =
  "flex h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-open:bg-muted data-open:text-foreground pointer-coarse:h-8 pointer-coarse:px-2 [&_svg]:size-3.5 [&_svg]:shrink-0"

type MenuName = "place" | "program" | "session"

function StripMenu({
  label,
  trigger,
  className,
  onOpenChange,
  children,
}: {
  readonly label: string
  readonly trigger: ReactNode
  readonly className?: string
  readonly onOpenChange: (open: boolean) => void
  readonly children: ReactNode
}) {
  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger aria-label={label} className={cn(CONTROL, className)}>
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="max-w-80 min-w-56"
        onCloseAutoFocus={(event) => {
          // The keys go to what an item opened, a dialog or home, or else back to the program.
          const hasDialog = document.querySelector('[role="dialog"]') !== null
          if (hasDialog || focusHome() || hasScreen()) event.preventDefault()
          focusScreen()
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const Note = ({ children }: { readonly children: ReactNode }) => (
  <span className="ml-auto shrink-0 pl-3 text-xs text-subtle-foreground tabular-nums">{children}</span>
)

/** The same program elsewhere: opened where it has a session, started where the item says so. */
function PlaceItems({ session, place }: { readonly session: SessionSummary; readonly place: Place }) {
  const { actions, data, openHome, places, recent, unseen } = useHud()
  const sessions = data.sessions ?? []
  const shown = places.filter((other) => other.isListed || other.key === place.key)
  const isShared = data.skillsIn.get(place.key)?.find((skill) => skill.name === session.skill)?.local === false

  return (
    <>
      {shown.map((other) => {
        const there = sessionsAt(sessions, other).filter((candidate) => candidate.skill === session.skill)
        const last = lastUsed(there, recent)
        const skill = other.isMissing
          ? undefined
          : data.skillsIn.get(other.key)?.find((candidate) => candidate.name === session.skill)
        const canStart = !last && skill && !skill.broken && (skill.local || isShared)

        return (
          <DropdownMenuItem
            key={other.key}
            aria-current={other.key === place.key || undefined}
            onSelect={() => {
              if (other.key === place.key) return
              if (last) actions.open(last)
              else if (canStart) void actions.start(session.skill, other)
              else openHome(other.key)
            }}
            className={cn(other.key === place.key && "font-medium")}
          >
            <PlaceMark place={other} />
            <PlaceName place={other} className="min-w-0" />
            {there.some((candidate) => unseen.has(candidate.sessionId)) && <UnseenDot />}
            {!last && <Note>{canStart ? `Start ${session.skill} here` : "Look inside"}</Note>}
          </DropdownMenuItem>
        )
      })}
      {places.length > shown.length && (
        <DropdownMenuItem onSelect={() => openHome(place.key, { showsAll: true })} className="text-muted-foreground">
          {places.length - shown.length} more places
        </DropdownMenuItem>
      )}
    </>
  )
}

/** The programs of the place, each to start a session of. The running ones are in the menu beside this one. */
function ProgramItems({ session, place }: { readonly session: SessionSummary; readonly place: Place }) {
  const { actions, data } = useHud()
  const { near, others } = programsAt(place, data.sessions ?? [], data.skillsIn)

  const item = (skill: SkillSummary) => (
    <DropdownMenuItem
      key={skill.name}
      title={skill.broken ?? skill.description}
      disabled={skill.broken !== undefined}
      onSelect={() => void actions.start(skill.name, place)}
      className={cn(skill.name === session.skill && "font-medium")}
    >
      <PlusIcon />
      <span className="truncate">{skill.name}</span>
      {skill.broken !== undefined && <Note>Broken</Note>}
    </DropdownMenuItem>
  )

  return (
    <>
      {near.map(item)}
      {near.length > 0 && others.length > 0 && <DropdownMenuSeparator />}
      {others.map(item)}
      {near.length + others.length === 0 && (
        <DropdownMenuItem disabled>{place.isMissing ? "This folder is gone" : "No programs"}</DropdownMenuItem>
      )}
    </>
  )
}

/** More would push the actions out of sight. Home has them all. */
const MAX_SESSIONS = 8

function SessionItems({
  session,
  place,
  onRename,
}: {
  readonly session: SessionSummary
  readonly place: Place
  readonly onRename: () => void
}) {
  const { actions, attempt, data, navigate, openHome, unseen } = useHud()
  const here = sessionsAt(data.sessions ?? [], place)
  const listed = here.filter((other, index) => index < MAX_SESSIONS || other === session)

  return (
    <>
      {here.length > 1 && (
        <>
          {listed.map((other) => (
            <DropdownMenuItem
              key={other.sessionId}
              aria-current={other === session || undefined}
              onSelect={() => other !== session && actions.open(other)}
              className={cn(other === session && "font-medium")}
            >
              <SessionName session={other} />
              {unseen.has(other.sessionId) && <UnseenDot />}
              <Note>{other.skill}</Note>
            </DropdownMenuItem>
          ))}
          {here.length > listed.length && (
            <DropdownMenuItem onSelect={() => openHome(place.key)} className="text-muted-foreground">
              {here.length - listed.length} more sessions
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuItem disabled={place.isMissing} onSelect={() => void actions.start(session.skill, place)}>
        <PlusIcon /> New session
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void actions.fork(session)}>
        <CopyPlusIcon /> Fork
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      {session.canUndo && (
        <DropdownMenuItem onSelect={() => void actions.undo(session)}>
          <UndoIcon /> Undo
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => void actions.reset(session)}>
        <RotateCcwIcon /> Reset
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void actions.reload(session)}>
        <RotateCwIcon /> Reload
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        title="The name your agent uses"
        onSelect={() => void attempt(() => navigator.clipboard.writeText(session.name))}
      >
        <CopyIcon /> Copy name <DropdownMenuShortcut className="max-w-32 truncate">{session.name}</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={onRename}>
        <PencilIcon /> Rename
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void actions.exportJson(session)}>
        <DownloadIcon /> Export JSON
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => navigate({ kind: "audit", sessionId: session.sessionId })}>
        <ScrollTextIcon /> Audit
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        onSelect={() => void attempt(() => data.patchSettings({ showStrip: !data.settings.showStrip }))}
      >
        {data.settings.showStrip ? <EyeOffIcon /> : <EyeIcon />}{" "}
        {data.settings.showStrip ? "Hide this strip" : "Keep this strip"}
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => void actions.close(session)}>
        <XIcon /> Close
      </DropdownMenuItem>
      <DropdownMenuItem variant="destructive" onSelect={() => void actions.remove(session)}>
        <Trash2Icon /> Delete
      </DropdownMenuItem>
    </>
  )
}

const Slash = () => (
  <span aria-hidden className="shrink-0 text-subtle-foreground/50">
    /
  </span>
)

/** Says to a finger what pointing says to a mouse: this opens. */
const Hint = () => <ChevronDownIcon aria-hidden className="hidden size-3! opacity-50 sm:pointer-coarse:block" />

function Address({
  session,
  onRename,
  onMenu,
}: {
  readonly session: SessionSummary
  readonly onRename: () => void
  readonly onMenu: (menu: MenuName, open: boolean) => void
}) {
  const { data, placeOf, places } = useHud()
  const { lookUpSkills } = data
  const place = placeOf(session)
  const trouble = troubleOf(session, data.skillsIn.get(session.workdir ?? ""))
  if (!place) return null

  return (
    <>
      <StripMenu
        label={`Place: ${placeText(place)}`}
        trigger={
          <>
            <PlaceMark place={place} />
            <PlaceName place={place} />
            <Hint />
          </>
        }
        className="max-w-72"
        onOpenChange={(open) => {
          if (open) lookUpSkills(places.filter((other) => other.isListed).map((other) => other.key))
          onMenu("place", open)
        }}
      >
        <PlaceItems session={session} place={place} />
      </StripMenu>
      <Slash />
      <StripMenu
        label={`Program: ${session.skill}`}
        trigger={
          <>
            <span className="truncate">{session.skill}</span>
            <Hint />
          </>
        }
        className="max-w-40 shrink-0 max-sm:max-w-28"
        onOpenChange={(open) => onMenu("program", open)}
      >
        <ProgramItems session={session} place={place} />
      </StripMenu>
      <Slash />
      <StripMenu
        label={`Session: ${titleOf(session)}`}
        trigger={
          <>
            <SessionAvatar sessionId={session.sessionId} className="size-3.5" />
            <span className="truncate font-medium text-foreground max-sm:hidden">{titleOf(session)}</span>
            <Hint />
          </>
        }
        className="shrink-[99] max-sm:shrink-0"
        onOpenChange={(open) => onMenu("session", open)}
      >
        <SessionItems session={session} place={place} onRename={onRename} />
      </StripMenu>
      {trouble && <span className="shrink-0 px-1 text-destructive">{trouble}</span>}
    </>
  )
}

const PAGES = [
  { kind: "audit", label: "Audit", icon: <ScrollTextIcon /> },
  { kind: "settings", label: "Settings", icon: <SettingsIcon /> },
] as const

/** Leads to the sessions that changed unseen, the last changed first. */
function News() {
  const { actions, data, unseen } = useHud()
  const news = (data.sessions ?? []).filter((session) => unseen.has(session.sessionId))
  const [next] = news
  if (!next) return null

  return (
    <button
      type="button"
      title={`${next.skill} · ${titleOf(next)}`}
      onClick={() => actions.open(next)}
      className={cn(CONTROL, "shrink-0 gap-1.5")}
    >
      <UnseenDot />
      <span className="tabular-nums">
        {news.length}
        <span className="max-sm:sr-only"> new</span>
      </span>
    </button>
  )
}

/** Home takes the keys and gives them back by itself: a button that is clicked must not hold them. */
const keepFocus = (event: MouseEvent): void => event.preventDefault()

export interface StripProps {
  readonly route: HudRoute
  readonly session: SessionSummary | undefined
  readonly isHomeOpen: boolean
  /** Opens home over the view, or closes it. */
  readonly onHome: () => void
  readonly onRename: (session: SessionSummary) => void
}

export function Strip({ route, session, isHomeOpen, onHome, onRename }: StripProps) {
  const { data, shortcut } = useHud()
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null)
  const isHidden = !data.settings.showStrip && route.kind === "session" && session !== undefined

  const strip = (
    <nav
      aria-label="Where you are"
      data-slot="strip"
      className="flex h-8 shrink-0 items-center gap-0.5 border-b border-border-subtle bg-background px-1.5 whitespace-nowrap select-none pointer-coarse:h-10"
    >
      <button
        type="button"
        aria-label="Home"
        title="Home"
        aria-expanded={isHomeOpen}
        onMouseDown={keepFocus}
        onClick={onHome}
        className={cn(CONTROL, "aria-expanded:bg-muted aria-expanded:text-foreground")}
      >
        <LayoutGridIcon />
      </button>
      {route.kind === "session" ? (
        session && (
          <Address
            session={session}
            onRename={() => onRename(session)}
            onMenu={(menu, open) => setOpenMenu((current) => (open ? menu : current === menu ? null : current))}
          />
        )
      ) : (
        <span className="px-1.5 font-medium">
          {PAGES.find((page) => page.kind === route.kind)?.label ?? "Baba Voss"}
        </span>
      )}
      <span className="flex-1" />
      <News />
      {(route.kind !== "session" || isHomeOpen) &&
        PAGES.map(({ kind, label, icon }) => (
          <RouteLink
            key={kind}
            to={{ kind }}
            aria-label={label}
            title={label}
            aria-current={kind === route.kind ? "page" : undefined}
            className={cn(CONTROL, "shrink-0 aria-[current=page]:text-foreground")}
          >
            {icon}
          </RouteLink>
        ))}
      <button
        type="button"
        aria-label={`Find (${shortcut})`}
        title="Find"
        onMouseDown={keepFocus}
        onClick={onHome}
        className={cn(CONTROL, "shrink-0")}
      >
        <SearchIcon />
        <kbd className="font-sans text-xs text-subtle-foreground pointer-coarse:hidden">{shortcut}</kbd>
      </button>
    </nav>
  )
  if (!isHidden) return strip

  return (
    // A hidden strip leaves a thin edge. Pointing at it, tapping it, or reaching it with Tab lays the strip over the screen.
    <div
      data-slot="strip-edge"
      tabIndex={-1}
      className="group/edge absolute inset-x-0 top-0 z-30 h-1.5 outline-none pointer-coarse:h-3"
    >
      <span
        aria-hidden
        className="absolute top-0.5 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-foreground/20"
      />
      <div
        className={cn(
          "relative shadow-popover",
          !openMenu &&
            "pointer-events-none opacity-0 group-focus-within/edge:pointer-events-auto group-focus-within/edge:opacity-100 group-hover/edge:pointer-events-auto group-hover/edge:opacity-100 group-focus/edge:pointer-events-auto group-focus/edge:opacity-100"
        )}
      >
        {strip}
      </div>
    </div>
  )
}
