// The shell: shows what the route names, lays the bar and the palette over it, and runs every action on a session

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { SearchXIcon, XIcon } from "lucide-react"
import { HudApiClient } from "../adapters/http.ts"
import { applyColorScheme, downloadJson, isApplePlatform, prefersDark, subscribePrefersDark } from "../adapters/page.ts"
import { readRecentSessions, readSelectedWorkdir, writeRecentSessions, writeSelectedWorkdir } from "../adapters/storage.ts"
import type { HudBootstrap, SessionSummary } from "../contracts/index.ts"
import { resolveAppearance } from "../core/appearance.ts"
import { isPaletteKey, paletteShortcut } from "../core/keys.ts"
import { pushRecent } from "../core/recents.ts"
import { Button } from "../ui/button.tsx"
import { AuditPage } from "./audit-page.tsx"
import { Bar } from "./bar.tsx"
import { HudContext } from "./context.ts"
import type { Hud, SessionActions } from "./context.ts"
import { focusPaletteField, PaletteDialog, PalettePage } from "./palette.tsx"
import { RenameDialog } from "./rename-dialog.tsx"
import { Card, ScreenFrame } from "./screen-frame.tsx"
import { SettingsPage } from "./settings-page.tsx"
import { useHudData } from "./use-hud-data.ts"
import type { ConnectionProblem } from "./use-hud-data.ts"
import { useRoute } from "./use-route.ts"

const NOTICE_MS = 6_000

const PROBLEMS: Readonly<Record<ConnectionProblem, string>> = {
  offline: "The daemon does not answer. Trying again.",
  unauthorized: "The daemon no longer knows this page. Reload it to go on.",
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** A menu or a dialog other than the palette owns the keys. */
const isPaletteCovered = (): boolean => document.querySelector('[role="menu"], [role="dialog"]:not([data-slot="palette"])') !== null

/** The session a route names. A session renamed while in view is followed to its new name. */
function useSessionInView(name: string | null, sessions: readonly SessionSummary[] | null): SessionSummary | undefined {
  const last = useRef<{ readonly name: string; readonly sessionId: string } | null>(null)
  const session =
    name === null
      ? undefined
      : (sessions?.find((candidate) => candidate.name === name || candidate.sessionId === name) ??
        sessions?.find((candidate) => last.current?.name === name && candidate.sessionId === last.current.sessionId))

  useEffect(() => {
    if (name !== null && session) last.current = { name, sessionId: session.sessionId }
  }, [name, session])

  return session
}

function Notice({ text, onReload, onClose }: { readonly text: string; readonly onReload?: (() => void) | undefined; readonly onClose?: () => void }) {
  return (
    <div
      role="alert"
      className="fixed bottom-3 left-1/2 z-60 flex max-w-[min(32rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-popover py-1.5 pr-1.5 pl-3 shadow-popover"
    >
      <span className="min-w-0 break-words">{text}</span>
      {onReload && (
        <Button size="sm" onClick={onReload}>
          Reload
        </Button>
      )}
      {onClose && (
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onClose}>
          <XIcon />
        </Button>
      )}
    </div>
  )
}

export function App({ bootstrap }: { readonly bootstrap: HudBootstrap }) {
  const client = useMemo(() => new HudApiClient(bootstrap.token), [bootstrap.token])
  const data = useHudData(client, bootstrap)
  const { refreshSessions, sessions, settings } = data
  const [route, navigate] = useRoute()
  const [recent, setRecent] = useState(readRecentSessions)
  const [selectedWorkdir, setSelectedWorkdir] = useState(() => readSelectedWorkdir() ?? bootstrap.initialWorkdir)
  const [isPaletteOpen, setIsPaletteOpen] = useState(false)
  const [renaming, setRenaming] = useState<SessionSummary | null>(null)
  const [reloads, setReloads] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const session = useSessionInView(route.kind === "session" ? route.name : null, sessions)
  const systemIsDark = useSyncExternalStore(subscribePrefersDark, prefersDark)
  const shortcut = paletteShortcut(isApplePlatform())

  useLayoutEffect(() => applyColorScheme(resolveAppearance(settings.appearance, systemIsDark)), [settings.appearance, systemIsDark])

  // Whatever the person chose is in view now, and what lay over the last view has done its work.
  useEffect(() => {
    setIsPaletteOpen(false)
    setRenaming(null)
  }, [route])

  useEffect(() => {
    if (route.kind === "session" && session && session.name !== route.name) {
      navigate({ kind: "session", name: session.name }, { replace: true })
    }
  }, [navigate, route, session])

  const selectWorkdir = useCallback((path: string | undefined) => {
    setSelectedWorkdir(path)
    writeSelectedWorkdir(path)
  }, [])

  const inViewId = session?.sessionId
  const inViewWorkdir = session?.workdir
  useEffect(() => {
    if (!inViewId) return
    // Storage also has the sessions of other tabs. This tab toggles between its own.
    writeRecentSessions(pushRecent(readRecentSessions(), inViewId))
    setRecent((current) => pushRecent(current, inViewId))
    if (inViewWorkdir) selectWorkdir(inViewWorkdir)
  }, [inViewId, inViewWorkdir, selectWorkdir])

  useEffect(() => {
    const place = session?.name ?? (route.kind === "session" ? route.name : route.kind === "home" ? "" : route.kind === "audit" ? "Audit" : "Settings")
    document.title = place ? `${session?.title || place} · Baba Voss` : "Baba Voss"
  }, [route, session?.name, session?.title])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)

    return () => clearTimeout(timer)
  }, [notice])

  const isHome = route.kind === "home"
  const openPalette = useCallback(() => {
    if (isHome) focusPaletteField()
    else setIsPaletteOpen(true)
  }, [isHome])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isPaletteKey(event)) return
      event.preventDefault()
      if (event.repeat || isPaletteCovered()) return
      if (isPaletteOpen) setIsPaletteOpen(false)
      else openPalette()
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [isPaletteOpen, openPalette])

  const attempt = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    try {
      await work()

      return true
    } catch (error) {
      setNotice(messageOf(error))

      return false
    }
  }, [])

  const actions = useMemo<SessionActions>(() => {
    const open = (target: SessionSummary) => navigate({ kind: "session", name: target.name })
    /** Does the work, and reads the sessions again whether or not it went well. */
    const change = async (work: () => Promise<unknown>): Promise<boolean> => {
      setNotice(null)
      const isDone = await attempt(work)
      await refreshSessions()

      return isDone
    }
    /** The list has the new session before the route names it. */
    const openNew = async (make: () => Promise<SessionSummary>): Promise<void> => {
      setNotice(null)
      await attempt(async () => {
        const made = await make()
        await refreshSessions()
        open(made)
      })
    }

    return {
      open,
      create: (skill, workdir) => openNew(() => client.createSession({ skill: skill.name, ...(workdir ? { workdir } : {}) })),
      fork: (target) => openNew(() => client.forkSession(target.sessionId)),
      rename: (target, name) => change(() => client.renameSession(target.sessionId, name)),
      undo: async (target) => void (await change(() => client.undoSession(target.sessionId))),
      reset: async (target) => void (await change(() => client.resetSession(target.sessionId))),
      reload: async (target) => {
        await change(() => client.reloadSession(target.sessionId))
        setReloads((count) => count + 1)
      },
      exportJson: async (target) =>
        void (await attempt(async () => downloadJson(`${target.name}.json`, await client.exportSession(target.sessionId)))),
    }
  }, [attempt, client, navigate, refreshSessions])

  const hud = useMemo<Hud>(
    () => ({ client, bootstrap, data, navigate, actions, recent, openPalette, shortcut, attempt }),
    [actions, attempt, bootstrap, client, data, navigate, openPalette, recent, shortcut],
  )

  const view = () => {
    switch (route.kind) {
      case "home":
        return <PalettePage workdir={selectedWorkdir} onWorkdir={selectWorkdir} />
      case "audit":
        return <AuditPage route={route} />
      case "settings":
        return <SettingsPage />
      case "session":
        if (session) return <ScreenFrame session={session} reloads={reloads + data.reconnects} />
        if (!sessions) return null

        return (
          <Card icon={<SearchXIcon className="text-muted-foreground" />} title={`No session is named ${route.name}`}>
            <p className="text-muted-foreground">It may have been removed or renamed.</p>
            <Button className="self-start" onClick={openPalette}>
              Find a session ({shortcut})
            </Button>
          </Card>
        )
    }
  }

  return (
    <HudContext value={hud}>
      <div className="h-full overflow-hidden">
        {view()}
        {session && <Bar key={session.sessionId} session={session} onRename={() => setRenaming(session)} />}
        {isPaletteOpen && !isHome && (
          <PaletteDialog
            currentId={session?.sessionId}
            workdir={session?.workdir ?? selectedWorkdir}
            onWorkdir={selectWorkdir}
            onClose={() => setIsPaletteOpen(false)}
          />
        )}
        {renaming && <RenameDialog session={renaming} onClose={() => setRenaming(null)} />}
        {data.problem ? (
          <Notice text={PROBLEMS[data.problem]} onReload={data.problem === "unauthorized" ? () => location.reload() : undefined} />
        ) : (
          notice && <Notice text={notice} onClose={() => setNotice(null)} />
        )}
      </div>
    </HudContext>
  )
}
