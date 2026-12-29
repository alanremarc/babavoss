// The shell: the strip, below it what the route names, home over both, and every action on a session

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { ReactNode } from "react"
import { SearchXIcon, XIcon } from "lucide-react"
import { HudApiClient } from "../adapters/http.ts"
import { applyColorScheme, downloadJson, isApplePlatform, prefersDark, subscribePrefersDark } from "../adapters/page.ts"
import { readChosenPlace, readRecentSessions, writeChosenPlace, writeRecentSessions } from "../adapters/storage.ts"
import type { HudBootstrap, SessionSummary } from "../contracts/index.ts"
import { resolveAppearance } from "../core/appearance.ts"
import { homeShortcut, isHomeKey } from "../core/keys.ts"
import { ANYWHERE, placesOf, placeText } from "../core/places.ts"
import type { Place } from "../core/places.ts"
import { previousSessionId, pushRecent } from "../core/recents.ts"
import { labelOf, openIds } from "../core/sessions.ts"
import { Button } from "../ui/button.tsx"
import { AuditPage } from "./audit-page.tsx"
import { HudContext } from "./context.ts"
import type { Hud, SessionActions } from "./context.ts"
import { focusHome, Home } from "./home.tsx"
import { RenameDialog } from "./rename-dialog.tsx"
import { Card, ScreenFrame } from "./screen-frame.tsx"
import { SettingsPage } from "./settings-page.tsx"
import { Strip } from "./strip.tsx"
import { useHudData } from "./use-hud-data.ts"
import type { ConnectionProblem } from "./use-hud-data.ts"
import { useRoute } from "./use-route.ts"
import { useUnseen } from "./use-seen.ts"

const NOTICE_MS = 6_000
/** Long enough to notice a mistake. After it, `babavoss restore` still does it. */
const UNDO_MS = 10_000

const PROBLEMS: Readonly<Record<ConnectionProblem, string>> = {
  offline: "The daemon does not answer. Trying again.",
  unauthorized: "The daemon no longer knows this page. Reload it to go on.",
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** A menu or a dialog owns the keys. */
const isCovered = (): boolean => document.querySelector('[role="menu"], [role="dialog"]') !== null

interface InView {
  readonly session: SessionSummary | undefined
  /** Id of the session that was in view under this name and is gone, so that it can be brought back. */
  readonly goneId: string | undefined
}

/** The session a route names. A session renamed while in view is followed to its new name. */
function useSessionInView(name: string | null, sessions: readonly SessionSummary[] | null): InView {
  const last = useRef<{ readonly name: string; readonly sessionId: string } | null>(null)
  const session =
    name === null
      ? undefined
      : (sessions?.find((candidate) => candidate.name === name || candidate.sessionId === name) ??
        sessions?.find((candidate) => last.current?.name === name && candidate.sessionId === last.current.sessionId))

  useEffect(() => {
    if (name !== null && session) last.current = { name, sessionId: session.sessionId }
  }, [name, session])

  return { session, goneId: !session && last.current?.name === name ? last.current?.sessionId : undefined }
}

function Notice({
  text,
  action,
  onClose,
}: {
  readonly text: ReactNode
  readonly action?: { readonly label: string; readonly run: () => void } | undefined
  readonly onClose?: () => void
}) {
  return (
    <div
      role="status"
      data-slot="notice"
      className="pointer-events-auto fixed bottom-3 left-1/2 z-60 flex max-w-[min(32rem,calc(100vw-1.5rem))] -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-popover py-1.5 pr-1.5 pl-3 shadow-popover"
    >
      <span className="min-w-0 break-words">{text}</span>
      {action && (
        <Button variant="ghost" size="sm" onClick={action.run}>
          {action.label}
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
  const [chosen, setChosen] = useState(() => bootstrap.initialWorkdir ?? readChosenPlace())
  const data = useHudData(client, bootstrap, chosen || undefined)
  const { refreshSessions, sessions, settings, workdirs } = data
  const [route, navigate] = useRoute()
  const [recent, setRecent] = useState(readRecentSessions)
  /** What home shows first while it lies over the view, or null while it is closed. */
  const [homeAt, setHomeAt] = useState<{ readonly place: string | undefined; readonly showsAll: boolean } | null>(null)
  const staysHome = useRef(false)
  const [renaming, setRenaming] = useState<SessionSummary | null>(null)
  const [reloads, setReloads] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<{ readonly session: SessionSummary; readonly wasInView: boolean } | null>(null)
  const { session, goneId } = useSessionInView(route.kind === "session" ? route.name : null, sessions)
  const unseen = useUnseen(sessions, session)
  const systemIsDark = useSyncExternalStore(subscribePrefersDark, prefersDark)
  const shortcut = homeShortcut(isApplePlatform())

  const places = useMemo(
    () => placesOf({ ...workdirs, sessions: sessions ?? [], chosen }),
    [chosen, sessions, workdirs]
  )
  const placeOf = useCallback(
    (of: SessionSummary): Place | undefined => places.find((place) => place.key === (of.workdir ?? ANYWHERE)),
    [places]
  )

  useLayoutEffect(
    () => applyColorScheme(resolveAppearance(settings.appearance, systemIsDark)),
    [settings.appearance, systemIsDark]
  )

  // Whatever the person chose is in view now, and what lay over the last view has done its work.
  useEffect(() => {
    // The session under home was closed or deleted there, and the person goes on with the list.
    if (!staysHome.current || route.kind === "home") setHomeAt(null)
    staysHome.current = false
    setRenaming(null)
  }, [route])

  useEffect(() => {
    if (route.kind === "session" && session && session.name !== route.name) {
      navigate({ kind: "session", name: session.name }, { replace: true })
    }
  }, [navigate, route, session])

  const choosePlace = useCallback((key: string) => {
    setChosen(key)
    writeChosenPlace(key)
  }, [])

  const inViewId = session?.sessionId
  const inViewPlace = session && (session.workdir ?? ANYWHERE)
  useEffect(() => {
    if (!inViewId) return
    // Storage also has the sessions of other tabs. This tab toggles between its own.
    writeRecentSessions(pushRecent(readRecentSessions(), inViewId))
    setRecent((current) => pushRecent(current, inViewId))
  }, [inViewId])
  // Whoever comes to a closed session opens it. When it is closed elsewhere while in view, it stays closed.
  const isInViewClosed = useRef(false)
  isInViewClosed.current = session?.closed === true
  useEffect(() => {
    if (inViewId && isInViewClosed.current) void client.openSession(inViewId).then(refreshSessions, () => undefined)
  }, [client, inViewId, refreshSessions, route])
  useEffect(() => {
    if (inViewPlace) choosePlace(inViewPlace)
  }, [choosePlace, inViewPlace])

  // A tab says the program first: that is what tells it from the tabs beside it.
  const place = session && placeOf(session)
  const pageTitle = session
    ? [session.skill, labelOf(session), place && placeText(place)].filter(Boolean).join(" · ")
    : route.kind === "session"
      ? route.name
      : route.kind === "home"
        ? ""
        : route.kind === "audit"
          ? "Audit"
          : "Settings"
  useEffect(() => {
    document.title = pageTitle ? (session ? pageTitle : `${pageTitle} · Baba Voss`) : "Baba Voss"
  }, [pageTitle, session])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)

    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!deleted) return
    const timer = setTimeout(() => setDeleted(null), UNDO_MS)

    return () => clearTimeout(timer)
  }, [deleted])

  const openHome = useCallback(
    (at?: string, { showsAll = false } = {}) => setHomeAt({ place: at ?? inViewPlace ?? chosen, showsAll }),
    [chosen, inViewPlace]
  )
  const closeHome = useCallback(() => setHomeAt(null), [])
  /** At `/` home is all there is, so it can only take the keys. */
  const toggleHome = useCallback(() => {
    if (route.kind === "home") focusHome()
    else if (homeAt) closeHome()
    else openHome()
  }, [closeHome, homeAt, openHome, route.kind])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isHomeKey(event)) return
      event.preventDefault()
      if (!event.repeat && !isCovered()) toggleHome()
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [toggleHome])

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

    /** Moves on from a session before it goes, so that the page never shows one that is not there. Tells whether it was in view. */
    const leave = (target: SessionSummary): boolean => {
      if (target.sessionId !== inViewId) return false
      const previousId = previousSessionId(recent, target.sessionId, openIds(sessions ?? []))
      const previous = sessions?.find((other) => other.sessionId === previousId)
      staysHome.current = homeAt !== null
      navigate(previous ? { kind: "session", name: previous.name } : { kind: "home" }, { replace: true })

      return true
    }

    return {
      open,
      start: (skill, at) =>
        openNew(() => client.createSession({ skill, ...(at.key === ANYWHERE ? {} : { workdir: at.key }) })),
      fork: (target) => openNew(() => client.forkSession(target.sessionId)),
      rename: (target, name) => change(() => client.renameSession(target.sessionId, name)),
      undo: async (target) => void (await change(() => client.undoSession(target.sessionId))),
      reset: async (target) => void (await change(() => client.resetSession(target.sessionId))),
      reload: async (target) => {
        await change(() => client.reloadSession(target.sessionId))
        setReloads((count) => count + 1)
      },
      exportJson: async (target) =>
        void (await attempt(async () =>
          downloadJson(`${target.name}.json`, await client.exportSession(target.sessionId))
        )),
      close: async (target) => {
        leave(target)
        await change(() => client.closeSession(target.sessionId))
      },
      remove: async (target) => {
        const wasInView = leave(target)
        if (await change(() => client.deleteSession(target.sessionId))) setDeleted({ session: target, wasInView })
        else if (wasInView) open(target)
      },
      restore: async (sessionId, { isOpened = false } = {}) => {
        setDeleted(null)
        setNotice(null)
        await attempt(async () => {
          const restored = await client.restoreSession(sessionId)
          await refreshSessions()
          if (isOpened) open(restored)
        })
      },
    }
  }, [attempt, client, homeAt, inViewId, navigate, recent, refreshSessions, sessions])

  const hud = useMemo<Hud>(
    () => ({
      client,
      bootstrap,
      data,
      places,
      placeOf,
      navigate,
      actions,
      recent,
      unseen,
      openHome,
      shortcut,
      attempt,
    }),
    [actions, attempt, bootstrap, client, data, navigate, openHome, placeOf, places, recent, shortcut, unseen]
  )

  const view = () => {
    switch (route.kind) {
      case "home":
        return (
          <Home currentId={undefined} firstPlace={chosen} isUnfolded={false} onPlace={choosePlace} onClose={null} />
        )
      case "audit":
        return <AuditPage route={route} />
      case "settings":
        return <SettingsPage />
      case "session":
        if (session) return <ScreenFrame session={session} reloads={reloads + data.reconnects} isInView={!homeAt} />
        if (!sessions) return null

        return (
          <Card
            icon={<SearchXIcon className="text-muted-foreground" />}
            title={goneId ? `${route.name} was deleted` : `No session is named ${route.name}`}
          >
            <p className="text-muted-foreground">
              {goneId ? "It was deleted somewhere else, by you or an agent." : "It may have been deleted or renamed."}
            </p>
            <div className="flex gap-2">
              {goneId && <Button onClick={() => void actions.restore(goneId, { isOpened: true })}>Restore it</Button>}
              <Button variant={goneId ? "outline" : "default"} onClick={() => openHome()}>
                Find a session
              </Button>
            </div>
          </Card>
        )
    }
  }

  const toast = () => {
    if (data.problem) {
      return (
        <Notice
          text={PROBLEMS[data.problem]}
          action={data.problem === "unauthorized" ? { label: "Reload", run: () => location.reload() } : undefined}
        />
      )
    }
    if (notice) return <Notice text={notice} onClose={() => setNotice(null)} />
    if (!deleted) return null
    const { session: gone, wasInView } = deleted

    return (
      <Notice
        text={`Deleted ${[gone.skill, labelOf(gone)].filter(Boolean).join(" · ")}`}
        action={{ label: "Undo", run: () => void actions.restore(gone.sessionId, { isOpened: wasInView }) }}
        onClose={() => setDeleted(null)}
      />
    )
  }

  return (
    <HudContext value={hud}>
      <div className="relative flex h-full flex-col overflow-hidden">
        <Strip
          route={route}
          session={session}
          isHomeOpen={homeAt !== null}
          onHome={toggleHome}
          onRename={setRenaming}
        />
        <div className="relative min-h-0 flex-1">
          <div inert={homeAt !== null} className="h-full">
            {view()}
          </div>
          {homeAt && (
            <Home
              key={`${homeAt.place} ${homeAt.showsAll}`}
              currentId={inViewId}
              firstPlace={homeAt.place}
              isUnfolded={homeAt.showsAll}
              onPlace={choosePlace}
              onClose={closeHome}
            />
          )}
        </div>
        {renaming && <RenameDialog session={renaming} onClose={() => setRenaming(null)} />}
        {toast()}
      </div>
    </HudContext>
  )
}
