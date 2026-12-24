// The session in view: its sandboxed screen, or a card when it failed or its skill has no screen

import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { RotateCcwIcon, RotateCwIcon, TerminalIcon, TriangleAlertIcon } from "lucide-react"
import type { SessionSummary } from "../contracts/index.ts"
import { isPaletteMessage, isReloadScreenMessage } from "../core/keys.ts"
import { Button } from "../ui/button.tsx"
import { useHud } from "./context.ts"
import { StatusDot } from "./marks.tsx"
import { skillsKey } from "./use-hud-data.ts"

const FRAME = 'iframe[data-slot="screen"]'

/** Gives the keys back to the screen in view, unless a dialog or a menu was opened meanwhile. */
export function focusScreen(): void {
  if (document.querySelector('[role="dialog"], [role="menu"]')) return
  document.querySelector<HTMLIFrameElement>(FRAME)?.focus()
}

export function Card({ icon, title, children }: { readonly icon: ReactNode; readonly title: string; readonly children: ReactNode }) {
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

function Screen({ session }: { readonly session: SessionSummary }) {
  const { openPalette } = useHud()
  const ref = useRef<HTMLIFrameElement | null>(null)
  const [frame, setFrame] = useState(0)

  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus()
  }, [frame])

  // Keys pressed inside the frame never reach this page, so the screen passes the palette key on as a message. It also
  // asks for a new frame when the daemon refuses its token: only a load that starts here sends the cookie for a new one.
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // The sandboxed frame has an opaque origin: only its window tells who sent this.
      if (event.source !== ref.current?.contentWindow) return
      if (isPaletteMessage(event.data)) openPalette()
      else if (isReloadScreenMessage(event.data)) setFrame((count) => count + 1)
    }
    window.addEventListener("message", onMessage)

    return () => window.removeEventListener("message", onMessage)
  }, [openPalette])

  return (
    <iframe
      key={frame}
      ref={ref}
      data-slot="screen"
      title={session.title || session.name}
      sandbox="allow-scripts"
      src={session.screenUrl}
      className="block h-screen w-screen border-0"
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

function HeadlessCard({ session }: { readonly session: SessionSummary }) {
  const facts = [
    ["Name", session.name],
    ["Title", session.title || "None"],
    ["Skill", session.skill],
    ["Schema", session.schema],
    ["Gen", String(session.gen)],
  ] as const

  return (
    <Card icon={<TerminalIcon className="text-muted-foreground" />} title={session.title || session.name}>
      <p className="flex items-center gap-2 text-muted-foreground">
        <StatusDot status={session.status} />
        This skill has no screen. Agents use the session as text.
      </p>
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

/** `reloads` counts the reloads asked for and the returns of a lost daemon, each of which loads the screen anew. */
export function ScreenFrame({ session, reloads }: { readonly session: SessionSummary; readonly reloads: number }) {
  const { data } = useHud()
  const { lookUpSkills } = data
  const skills = data.skillsIn.get(skillsKey(session.workdir))

  useEffect(() => lookUpSkills(session.workdir), [lookUpSkills, session.workdir])

  if (session.status === "error") return <ErrorCard session={session} />
  if (!skills) return null
  if (skills.find((skill) => skill.name === session.skill)?.hasScreen === false) return <HeadlessCard session={session} />

  return <Screen key={`${session.sessionId}:${reloads}`} session={session} />
}
