// The babas of one home as this browser tab holds them: which are listed, warm, loading, or changed, and what the person does to them

import { useCallback, useEffect, useRef, useState } from "react"
import type {
  ApiBabasResponse,
  ApiAvatarBabaResponse,
  ApiBabaSummary,
  ApiCloseBabaResponse,
  ApiOpenBabaResponse,
  ApiReloadBabaResponse,
  ApiRenameBabaRequest,
  ApiRenameBabaResponse,
  ApiResetBabaResponse,
  ApiUndoResetResponse,
} from "../sdk/contracts/index.ts"
import { babaName, isOpen } from "./babas.ts"
import type { StudioBootstrap } from "./context.tsx"
import type { HostApi } from "./host-connection.ts"
import { babaPlace } from "./studio-routes.ts"

type Refusable<T> = T & { readonly error?: { readonly message: string } }

const warmBabasKey = (slug: string): string => `babastudio.warmBabas.v2.${slug}`

function loadWarmIds(slug: string): readonly string[] {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(warmBabasKey(slug)) ?? "[]") as unknown

    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length > 0) : []
  } catch {
    return []
  }
}

/** A set of ids that keeps its identity while nothing in it changes. */
function useIds() {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set())
  const add = useCallback((id: string) => setIds((cur) => (cur.has(id) ? cur : new Set(cur).add(id))), [])
  const drop = useCallback(
    (id: string) => setIds((cur) => (cur.has(id) ? new Set([...cur].filter((other) => other !== id)) : cur)),
    [],
  )

  return [ids, add, drop] as const
}

export function useBabas({
  bootstrap,
  slug,
  homeDir,
  activeId,
  api,
  notify,
  navigate,
  refresh,
}: {
  readonly bootstrap: StudioBootstrap
  readonly slug: string
  readonly homeDir: string
  /** The baba in view. */
  readonly activeId: string | null
  readonly api: HostApi
  readonly notify: (text: string) => void
  readonly navigate: (place: string) => void
  readonly refresh: () => Promise<void>
}) {
  const [babas, setBabas] = useState<readonly ApiBabaSummary[]>(() => bootstrap.initial?.babas ?? [])
  const [loaded, setLoaded] = useState(() => Boolean(bootstrap.initial?.babas))
  /** The babas whose frames stay in this tab, in the order they were opened here. */
  const [warmIds, setWarmIds] = useState<readonly string[]>(() => loadWarmIds(slug))
  const [readyIds, addReady, dropReady] = useIds()
  /** Asked for by id, and not in view yet. */
  const [pendingIds, addPending, dropPending] = useIds()
  const [closingIds, addClosing, dropClosing] = useIds()
  /** Skills whose new baba is on its way. */
  const [openingSkills, addOpeningSkill, dropOpeningSkill] = useIds()
  /** Opened here, and perhaps still asleep in what the host reports. */
  const [openingIds, addOpening, dropOpening] = useIds()
  const [loadingIds, addLoading, dropLoading] = useIds()
  const [unreadIds, addUnread, dropUnread] = useIds()

  const babasRef = useRef(babas)
  babasRef.current = babas
  const activeRef = useRef(activeId)
  activeRef.current = activeId
  const readyRef = useRef(readyIds)
  readyRef.current = readyIds
  const closingRef = useRef(closingIds)
  closingRef.current = closingIds
  const warmRef = useRef(warmIds)
  warmRef.current = warmIds
  const waiters = useRef(new Map<string, (() => void)[]>())
  const loadTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const reopened = useRef(new Set<string>())
  const seenGens = useRef<Map<string, number> | null>(null)
  seenGens.current ??= new Map(babas.map((baba) => [baba.babaId, baba.gen]))

  const nameOf = useCallback((babaId: string): string => {
    const baba = babasRef.current.find((b) => b.babaId === babaId)

    return baba ? babaName(baba) : babaId
  }, [])

  const warm = useCallback((babaId: string) => setWarmIds((cur) => (cur.includes(babaId) ? cur : [...cur, babaId])), [])

  const settle = useCallback((babaId: string) => {
    clearTimeout(loadTimers.current.get(babaId))
    loadTimers.current.delete(babaId)
    const done = waiters.current.get(babaId) ?? []
    waiters.current.delete(babaId)
    done.forEach((resolve) => resolve())
  }, [])

  const markReady = useCallback(
    (babaId: string) => {
      addReady(babaId)
      dropLoading(babaId)
      settle(babaId)
    },
    [addReady, dropLoading, settle],
  )

  /** Resolves when the baba's frame says it is ready, or after `timeoutMs`, whichever is first. */
  const whenReady = useCallback(
    (babaId: string, timeoutMs = 2_500): Promise<void> => {
      if (readyRef.current.has(babaId)) {
        return Promise.resolve()
      }

      return new Promise<void>((resolve) => {
        const timer = setTimeout(() => markReady(babaId), timeoutMs)
        const done = () => {
          clearTimeout(timer)
          resolve()
        }
        waiters.current.set(babaId, [...(waiters.current.get(babaId) ?? []), done])
      })
    },
    [markReady],
  )

  /** A bundle that never announces itself counts as ready shortly after its document loaded. */
  const frameLoaded = useCallback(
    (babaId: string) => {
      if (readyRef.current.has(babaId)) {
        return
      }
      clearTimeout(loadTimers.current.get(babaId))
      loadTimers.current.set(babaId, setTimeout(() => markReady(babaId), 180))
    },
    [markReady],
  )

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const allowed = ev.origin === location.origin || ev.origin.endsWith(`.localhost:${bootstrap.port}`)
      if (!allowed || !ev.data || typeof ev.data !== "object") {
        return
      }
      // Older bundles announce themselves as `baba:task:ready` or `baba:page:ready`.
      const msg = ev.data as { type?: unknown; babaId?: unknown; taskId?: unknown; pageId?: unknown }
      const id =
        msg.type === "baba:ready"
          ? msg.babaId
          : msg.type === "baba:task:ready"
            ? msg.taskId
            : msg.type === "baba:page:ready"
              ? msg.pageId
              : undefined
      if (typeof id === "string" && id.length > 0) {
        markReady(id)
      }
    }
    window.addEventListener("message", onMessage)
    const timers = loadTimers.current

    return () => {
      window.removeEventListener("message", onMessage)
      timers.forEach((timer) => clearTimeout(timer))
      timers.clear()
    }
  }, [bootstrap.port, markReady])

  /** Takes the list the host just gave, and marks what changed out of view. */
  const receive = useCallback(
    (next: ApiBabasResponse["babas"]) => {
      const gens = seenGens.current!
      for (const baba of next) {
        const seen = gens.get(baba.babaId)
        if (seen !== undefined && baba.gen > seen && baba.runtime !== "closed" && baba.babaId !== activeRef.current) {
          addUnread(baba.babaId)
        }
        gens.set(baba.babaId, baba.gen)
      }
      setBabas(next)
      setLoaded(true)
    },
    [addUnread],
  )

  const show = useCallback(
    async (babaId: string) => {
      if (!warmRef.current.includes(babaId) || !readyRef.current.has(babaId)) {
        addPending(babaId)
        warm(babaId)
        await whenReady(babaId)
        dropPending(babaId)
      }
      navigate(babaPlace(babaId))
    },
    [addPending, dropPending, navigate, warm, whenReady],
  )

  /** Opens the baba named by `babaId`, or a new one. */
  const openBaba = useCallback(
    async (skill: string, babaId?: string) => {
      if (babaId && babasRef.current.some((b) => b.babaId === babaId && isOpen(b))) {
        await show(babaId)

        return
      }
      const [begin, end] = babaId ? [addPending, dropPending] : [addOpeningSkill, dropOpeningSkill]
      const key = babaId ?? skill
      begin(key)
      try {
        const res = await api<Refusable<ApiOpenBabaResponse>>("/__api/open", {
          method: "POST",
          body: JSON.stringify({ skill, ...(babaId ? { babaId } : {}), home: slug }),
        })
        if (res.error) {
          notify(res.error.message)

          return
        }
        const opened = {
          runtime: "browser",
          gen: res.gen,
          url: res.url,
          studioUrl: res.studioUrl,
          updatedAt: new Date().toISOString(),
          ...(res.name ? { name: res.name } : {}),
        } as const
        setBabas((cur) =>
          cur.some((b) => b.babaId === res.babaId)
            ? cur.map((b) => (b.babaId === res.babaId ? { ...b, ...opened } : b))
            : [...cur, { babaId: res.babaId, skill: res.skill, homeDir, route: "/", hasSave: res.resumed, avatar: "", blueprintAvatar: "", ...opened }],
        )
        addOpening(res.babaId)
        warm(res.babaId)
        addLoading(res.babaId)
        void refresh()
        setTimeout(() => dropOpening(res.babaId), 4_000)

        await whenReady(res.babaId)
        navigate(babaPlace(res.babaId))
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err))
      } finally {
        end(key)
      }
    },
    [
      addLoading,
      addOpening,
      addOpeningSkill,
      addPending,
      api,
      dropOpening,
      dropOpeningSkill,
      dropPending,
      homeDir,
      navigate,
      notify,
      refresh,
      show,
      slug,
      warm,
      whenReady,
    ],
  )

  /** Ends a baba in this tab. If it is in view, another open baba of its skill takes its place, or home does. */
  const leave = useCallback(
    async (babaId: string, end: () => Promise<{ readonly stays: boolean }>) => {
      if (closingRef.current.has(babaId)) {
        return
      }
      addClosing(babaId)
      const leaving = babasRef.current.find((b) => b.babaId === babaId)
      const siblings =
        leaving && activeRef.current === babaId
          ? babasRef.current.filter(
              (b) => b.babaId !== babaId && b.skill === leaving.skill && isOpen(b) && !closingRef.current.has(b.babaId),
            )
          : []
      const sibling = siblings.find((b) => readyRef.current.has(b.babaId)) ?? siblings[0]

      try {
        if (sibling) {
          warm(sibling.babaId)
        }
        const [{ stays }] = await Promise.all([end(), sibling ? whenReady(sibling.babaId) : undefined])

        if (activeRef.current === babaId) {
          navigate(sibling ? babaPlace(sibling.babaId) : "/")
        }
        settle(babaId)
        setBabas((cur) =>
          stays
            ? cur.map((b) => (b.babaId === babaId ? { ...b, runtime: "closed", open: false, hasSave: true } : b))
            : cur.filter((b) => b.babaId !== babaId),
        )
        setWarmIds((cur) => cur.filter((id) => id !== babaId))
        dropReady(babaId)
        dropOpening(babaId)
        dropLoading(babaId)
        void refresh()
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err))
      } finally {
        dropClosing(babaId)
      }
    },
    [addClosing, dropClosing, dropLoading, dropOpening, dropReady, navigate, notify, refresh, settle, warm, whenReady],
  )

  const closeBaba = useCallback(
    (babaId: string) =>
      leave(babaId, async () => {
        const res = await api<Refusable<ApiCloseBabaResponse>>("/__api/close", {
          method: "POST",
          body: JSON.stringify({ babaId }),
        })
        if (res.error) {
          throw new Error(res.error.message)
        }

        return { stays: res.saved }
      }),
    [api, leave],
  )

  const deleteBaba = useCallback(
    (babaId: string) => {
      const name = nameOf(babaId)

      return leave(babaId, async () => {
        const res = await api<Refusable<object>>(`/__api${babaPlace(babaId)}`, { method: "DELETE" })
        if (res.error) {
          throw new Error(res.error.message)
        }
        notify(`Deleted ${name}`)

        return { stays: false }
      })
    },
    [api, leave, nameOf, notify],
  )

  /** Sends one request about a baba. Null when the host refused it, which the person has then read. */
  const ask = useCallback(
    async <T extends object>(path: string, body: object): Promise<T | null> => {
      const res = await api<Refusable<T>>(path, { method: "POST", body: JSON.stringify(body) }).catch((err: unknown) => ({
        error: { message: err instanceof Error ? err.message : String(err) },
      }))
      if (res.error) {
        notify(res.error.message)

        return null
      }

      return res as T
    },
    [api, notify],
  )

  const resetBaba = useCallback(
    async (babaId: string) => {
      const res = await ask<ApiResetBabaResponse>(`/__api${babaPlace(babaId)}/reset`, { home: slug })
      if (!res) {
        return
      }
      notify(`Reset ${nameOf(babaId)}${res.canUndo ? ". Undo is in its sheet" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, ask, nameOf, notify, refresh, slug],
  )

  const undoReset = useCallback(
    async (babaId: string) => {
      const res = await ask<ApiUndoResetResponse>(`/__api${babaPlace(babaId)}/undo`, { home: slug })
      if (!res) {
        return
      }
      notify(`Undid the reset of ${nameOf(babaId)}${res.canUndo ? ". Undo again returns to the newer work" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, ask, nameOf, notify, refresh, slug],
  )

  /** Wakes the baba on its blueprint's code of now. A failed update is tried again the same way. */
  const reloadBaba = useCallback(
    async (babaId: string) => {
      addLoading(babaId)
      await ask<ApiReloadBabaResponse>("/__api/reload", { babaId })
      dropLoading(babaId)
      await refresh()
    },
    [addLoading, ask, dropLoading, refresh],
  )

  const redrawBaba = useCallback(
    async (babaId: string) => {
      const res = await ask<ApiAvatarBabaResponse>(`/__api${babaPlace(babaId)}/avatar`, {})
      if (res?.problem) {
        notify(`${nameOf(babaId)}: ${res.problem}`)
      }
      await refresh()
    },
    [ask, nameOf, notify, refresh],
  )

  /** An empty name gives the baba back the one it was born with. */
  const renameBaba = useCallback(
    async (babaId: string, name: string) => {
      const baba = babasRef.current.find((b) => b.babaId === babaId)
      const next = name.trim()
      if (!baba || next === (baba.name ?? "")) {
        return
      }
      const rename = (to: string | undefined) =>
        setBabas((cur) =>
          cur.map((b) => {
            if (b.babaId !== babaId) {
              return b
            }
            const { name: _old, ...rest } = b

            return to ? { ...rest, name: to } : rest
          }),
        )
      rename(next)
      const body: ApiRenameBabaRequest = { name: next, homeDir: baba.homeDir }
      const res = await ask<ApiRenameBabaResponse>(`/__api${babaPlace(babaId)}/rename`, body)
      rename(res ? res.name : baba.name)
    },
    [ask],
  )

  /** The host put new code into an open baba. */
  const wasReloaded = useCallback(
    (babaId: string) => {
      dropLoading(babaId)
      notify(`Reloaded ${nameOf(babaId)}`)
    },
    [dropLoading, nameOf, notify],
  )

  // Whatever way a baba came into view, it needs a frame, and it has been seen.
  useEffect(() => {
    if (activeId) {
      warm(activeId)
      dropUnread(activeId)
    }
  }, [activeId, dropUnread, warm])

  useEffect(() => {
    try {
      sessionStorage.setItem(warmBabasKey(slug), JSON.stringify(warmIds))
    } catch {
      // Without storage, the frames only do not come back after a reload.
    }
  }, [slug, warmIds])

  useEffect(() => {
    if (!loaded) {
      return
    }
    const open = new Set(babas.filter(isOpen).map((b) => b.babaId))
    // A refresh racing the open can still report the baba asleep, so it counts as opening until its frame is ready too.
    for (const id of openingIds) {
      if (open.has(id) && readyIds.has(id)) {
        dropOpening(id)
      }
    }
    setWarmIds((cur) => {
      const next = cur.filter((id) => open.has(id) || openingIds.has(id) || pendingIds.has(id) || closingIds.has(id))

      return next.length === cur.length ? cur : next
    })
  }, [babas, closingIds, dropOpening, loaded, openingIds, pendingIds, readyIds])

  // The address can name a sleeping baba, which wakes, or one that is gone, which leads home.
  useEffect(() => {
    if (!loaded || !activeId || openingIds.has(activeId) || closingIds.has(activeId)) {
      return
    }
    const baba = babas.find((b) => b.babaId === activeId)
    if (!baba) {
      navigate("/")
    } else if (baba.runtime === "closed" && !reopened.current.has(activeId)) {
      reopened.current.add(activeId)
      void openBaba(baba.skill, activeId)
    }
  }, [activeId, babas, closingIds, loaded, navigate, openBaba, openingIds])

  return {
    babas,
    warmIds,
    readyIds,
    pendingIds,
    closingIds,
    openingIds,
    openingSkills,
    loadingIds,
    unreadIds,
    receive,
    frameLoaded,
    wasReloaded,
    show,
    openBaba,
    closeBaba,
    deleteBaba,
    resetBaba,
    undoReset,
    reloadBaba,
    redrawBaba,
    renameBaba,
  }
}

export type Babas = ReturnType<typeof useBabas>
