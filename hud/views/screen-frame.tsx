// The session in view: its sandboxed screen, or a card when it failed or its program has no screen

import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { RotateCcwIcon, RotateCwIcon, TerminalIcon, TriangleAlertIcon } from "lucide-react"
import type { SessionSummary } from "../contracts/index.ts"
import { isReloadScreenMessage, isHomeMessage } from "../core/keys.ts"
import { Button } from "../ui/button.tsx"
import { useHud } from "./context.ts"
import { skillsKey } from "./use-hud-data.ts"

const FRAME = 'iframe[data-slot="screen"]'

export const hasScreen = (): boolean => document.querySelector(FRAME) !== null

/** Gives the keys back to the screen in view, unless a dialog or a menu was opened meanwhile, or home lies over it. */
export function focusScreen(): void {
  if (document.querySelector('[role="dialog"], [role="menu"]')) return
  const frame = document.querySelector<HTMLIFrameElement>(FRAME)
  if (!frame?.closest("[inert]")) frame?.focus()
}

export function Card({
  icon,
  title,
  children,
}: {
  readonly icon: ReactNode
  readonly title: string
  readonly children: ReactNode
}) {
  return (
    <main className="flex h-full items-center justify-center p-6">
      <section className="flex w-full max-w-md flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-popover">
        <h1 className="flex items-center gap-2 text-base font-medium [&_svg]:size-4 [&_svg]:shrink-0">
          {icon}
          <span className="truncate">{title}</span>
        </h1>
        {children}
      </section>
    </main>
  )
}

function Screen({ session, isInView }: { readonly session: SessionSummary; readonly isInView: boolean }) {
  const { openHome } = useHud()
  const ref = useRef<HTMLIFrameElement | null>(null)
  const [frame, setFrame] = useState(0)

  useEffect(() => {
    if (isInView && document.activeElement === document.body) ref.current?.focus()
  }, [frame, isInView])

  // Keys pressed inside the frame never reach this page, so the screen passes the home key on as a message. It also
  // asks for a new frame when the daemon refuses its token: only a load that starts here sends the cookie for a new one.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // The sandboxed frame has an opaque origin: only its window tells who sent this.
      if (event.source !== ref.current?.contentWindow) return
      if (isHomeMessage(event.data)) openHome()
      else if (isReloadScreenMessage(event.data)) setFrame((count) => count + 1)
    }
    window.addEventListener("message", onMessage)

    return () => window.removeEventListener("message", onMessage)
  }, [openHome])

  return (
    <iframe
      key={frame}
      ref={ref}
      data-slot="screen"
      title={session.title || session.name}
      sandbox="allow-scripts"
      src={session.screenUrl}
      className="block h-full w-full border-0"
    />
  )
}

function ErrorCard({ session }: { readonly session: SessionSummary }) {
  const { actions } = useHud()

  return (
    <Card icon={<TriangleAlertIcon className="text-destructive" />} title={`${session.name} cannot run`}>
      <p className="max-h-60 overflow-y-auto font-mono text-xs break-words whitespace-pre-wrap text-muted-foreground">
        {session.error ?? "The program did not say why."}
      </p>
      <p className="text-muted-foreground">Its saved state is untouched. A reset starts over and can be undone.</p>
      <div className="flex gap-2">
        <Button onClick={() => void actions.reload(session)}>
          <RotateCwIcon /> Reload
        </Button>
        <Button variant="outline" onClick={() => void actions.reset(session)}>
          <RotateCcwIcon /> Reset
        </Button>
      </div>
    </Card>
  )
}

/** The daemon says when the program is built again, and then the screen takes this card's place. */
function MissingCard({ session }: { readonly session: SessionSummary }) {
  return (
    <Card icon={<TriangleAlertIcon className="text-destructive" />} title={`The program ${session.skill} is missing`}>
      <p className="text-muted-foreground">
        Its saved state is untouched. Ask your agent to build the skill again, and the session goes on from here.
      </p>
    </Card>
  )
}

function HeadlessCard({ session }: { readonly session: SessionSummary }) {
  const facts = [
    ["Name", session.name],
    ["Title", session.title || "None"],
    ["Program", session.skill],
    ["Schema", session.schema],
    ["Gen", String(session.gen)],
  ] as const

  return (
    <Card icon={<TerminalIcon className="text-muted-foreground" />} title={session.title || session.name}>
      <p className="text-muted-foreground">This program has no screen. Agents use the session as text.</p>
      <dl className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-3 gap-y-1">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="truncate tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <code className="rounded-md bg-well px-2 py-1.5 font-mono text-xs select-all">babavoss {session.name}</code>
    </Card>
  )
}

/**
 * `reloads` counts the reloads asked for and the returns of a lost daemon, each of which loads the screen anew.
 * While home lies over it, the screen leaves the keys alone.
 */
export function ScreenFrame({
  session,
  reloads,
  isInView,
}: {
  readonly session: SessionSummary
  readonly reloads: number
  readonly isInView: boolean
}) {
  const { data } = useHud()
  const { lookUpSkills } = data
  const skills = data.skillsIn.get(skillsKey(session.workdir))

  useEffect(() => lookUpSkills([skillsKey(session.workdir)]), [lookUpSkills, session.workdir])

  if (session.status === "error") return <ErrorCard session={session} />
  if (!skills) return null
  const skill = skills.find((candidate) => candidate.name === session.skill)
  if (!skill) return <MissingCard session={session} />
  if (!skill.hasScreen) return <HeadlessCard session={session} />

  return <Screen key={`${session.sessionId}:${reloads}`} session={session} isInView={isInView} />
}
