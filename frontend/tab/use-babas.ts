// The babas of the voss as this tab holds them: which are listed, on their way in or out, or changed, and what the person does to them

import { useCallback, useEffect, useRef, useState } from "react"
import type { ApiBabaSummary, ApiOpenBabaResponse, StudioBootstrap } from "../../sdk/contracts/index.ts"
import { babaName, isOpen } from "../core/babas.ts"
import { babaPlace } from "../core/studio-routes.ts"
import { errorText } from "../core/words.ts"
import type { VossApi } from "../voss/connection.ts"
import * as requests from "../voss/requests.ts"
import { useIds } from "./use-ids.ts"
import { useScreens } from "./use-screens.ts"

/** Names a new baba that is on its way: `what` is its tool, or the firmware file it is made from. */
export const startKey = (what: string, folder: string): string => `${folder}\n${what}`

export function useBabas({
  bootstrap,
  activeId,
  api,
  notify,
  navigate,
  refresh,
}: {
  readonly bootstrap: StudioBootstrap
  /** The baba in view. */
  readonly activeId: string | null
  readonly api: VossApi
  readonly notify: (text: string) => void
  readonly navigate: (place: string) => void
  readonly refresh: () => Promise<void>
}) {
  const [babas, setBabas] = useState(bootstrap.initial.babas)
  const {
    screenIds,
    readyIds,
    loadingIds,
    addLoading,
    dropLoading,
    keepScreen,
    keepScreens,
    dropScreen,
    isReady,
    isAtHand,
    whenReady,
    frameLoaded,
  } = useScreens({ port: bootstrap.port })
  /** Asked for by id, and not in view yet. */
  const [pendingIds, addPending, dropPending] = useIds()
  const [closingIds, addClosing, dropClosing] = useIds()
  /** New babas on their way, each as `startKey` names it. */
  const [startingKeys, addStarting, dropStarting] = useIds()
  /** Opened here, and perhaps still asleep in what the voss reports. */
  const [openingIds, addOpening, dropOpening] = useIds()
  const [unreadIds, addUnread, dropUnread] = useIds()

  const babasRef = useRef(babas)
  babasRef.current = babas
  const activeRef = useRef(activeId)
  activeRef.current = activeId
  const closingRef = useRef(closingIds)
  closingRef.current = closingIds
  const reopened = useRef(new Set<string>())
  const seenGens = useRef<Map<string, number> | null>(null)
  seenGens.current ??= new Map(babas.map((baba) => [baba.babaId, baba.gen]))

  const nameOf = useCallback((babaId: string): string => {
    const baba = babasRef.current.find((b) => b.babaId === babaId)

    return baba ? babaName(baba) : babaId
  }, [])

  /** Takes the list the voss just gave, and marks what changed out of view. */
  const receive = useCallback(
    (next: readonly ApiBabaSummary[]) => {
      const gens = seenGens.current!
      for (const baba of next) {
        const seen = gens.get(baba.babaId)
        if (seen !== undefined && baba.gen > seen && baba.status !== "asleep" && baba.babaId !== activeRef.current) {
          addUnread(baba.babaId)
        }
        gens.set(baba.babaId, baba.gen)
      }
      setBabas(next)
    },
    [addUnread],
  )

  const show = useCallback(
    async (babaId: string) => {
      if (!isAtHand(babaId)) {
        addPending(babaId)
        keepScreen(babaId)
        await whenReady(babaId)
        dropPending(babaId)
      }
      navigate(babaPlace(babaId))
    },
    [addPending, dropPending, isAtHand, keepScreen, navigate, whenReady],
  )

  /** Shows the baba the voss just opened or made, once its screen is ready. */
  const showOpened = useCallback(
    async (res: ApiOpenBabaResponse, folder: string) => {
      const opened = {
        status: "shown",
        gen: res.gen,
        url: res.url,
        studioUrl: res.studioUrl,
        updatedAt: new Date().toISOString(),
        ...(res.name ? { name: res.name } : {}),
      } as const
      setBabas((cur) =>
        cur.some((b) => b.babaId === res.babaId)
          ? cur.map((b) => (b.babaId === res.babaId ? { ...b, ...opened } : b))
          : [...cur, { babaId: res.babaId, tool: res.tool, folder, route: "/", saved: res.gen > 0, avatar: "", firmwareAvatar: "", address: res.babaId, ...opened }],
      )
      addOpening(res.babaId)
      keepScreen(res.babaId)
      addLoading(res.babaId)
      void refresh()
      setTimeout(() => dropOpening(res.babaId), 4_000)

      await whenReady(res.babaId)
      navigate(babaPlace(res.babaId))
    },
    [addLoading, addOpening, dropOpening, keepScreen, navigate, refresh, whenReady],
  )

  /** Shows a baba of the list, awake again if it slept. */
  const openBaba = useCallback(
    async (baba: ApiBabaSummary) => {
      const { babaId, folder } = baba
      if (isOpen(baba)) {
        await show(babaId)

        return
      }
      addPending(babaId)
      try {
        await showOpened(await requests.openBaba(api, babaId), folder)
      } catch (err) {
        notify(errorText(err))
      } finally {
        dropPending(babaId)
      }
    },
    [addPending, api, dropPending, notify, show, showOpened],
  )

  /** Starts a baba that points at the folder. `what` names it on its way, as `startKey` says. */
  const start = useCallback(
    async (what: string, from: { readonly tool: string } | { readonly file: string }, folder: string) => {
      const key = startKey(what, folder)
      addStarting(key)
      try {
        await showOpened(await requests.newBaba(api, { ...from, folder }), folder)
      } catch (err) {
        notify(errorText(err))
      } finally {
        dropStarting(key)
      }
    },
    [addStarting, api, dropStarting, notify, showOpened],
  )

  /** Starts a baba from a tool of the folder. */
  const newBaba = useCallback((tool: string, folder: string) => start(tool, { tool }, folder), [start])

  /** Starts a baba from a firmware file of this computer. */
  const newBabaOfFile = useCallback((file: string, folder: string) => start(file, { file }, folder), [start])

  /** Ends a baba in this tab. If it is in view, another open baba of its tool and folder takes its place, or the palette does. */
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
              (b) =>
                b.babaId !== babaId && b.tool === leaving.tool && b.folder === leaving.folder && isOpen(b) && !closingRef.current.has(b.babaId),
            )
          : []
      const sibling = siblings.find((b) => isReady(b.babaId)) ?? siblings[0]

      try {
        if (sibling) {
          keepScreen(sibling.babaId)
        }
        const [{ stays }] = await Promise.all([end(), sibling ? whenReady(sibling.babaId) : undefined])

        if (activeRef.current === babaId) {
          navigate(sibling ? babaPlace(sibling.babaId) : "/")
        }
        setBabas((cur) =>
          stays
            ? cur.map((b) => (b.babaId === babaId ? { ...b, status: "asleep", open: false, saved: true } : b))
            : cur.filter((b) => b.babaId !== babaId),
        )
        dropScreen(babaId)
        dropOpening(babaId)
        void refresh()
      } catch (err) {
        notify(errorText(err))
      } finally {
        dropClosing(babaId)
      }
    },
    [addClosing, dropClosing, dropOpening, dropScreen, isReady, keepScreen, navigate, notify, refresh, whenReady],
  )

  const closeBaba = useCallback(
    (babaId: string) =>
      leave(babaId, async () => {
        const { saved } = await requests.closeBaba(api, babaId)

        return { stays: saved }
      }),
    [api, leave],
  )

  const deleteBaba = useCallback(
    (babaId: string) => {
      const name = nameOf(babaId)

      return leave(babaId, async () => {
        await requests.deleteBaba(api, babaId)
        notify(`Deleted ${name}`)

        return { stays: false }
      })
    },
    [api, leave, nameOf, notify],
  )

  /** The answer to a request, or null when it failed, which the person has then read. */
  const answerOf = useCallback(
    async <T>(request: Promise<T>): Promise<T | null> => {
      try {
        return await request
      } catch (err) {
        notify(errorText(err))

        return null
      }
    },
    [notify],
  )

  /** Starts a baba from the present state of this one, and shows it. */
  const forkBaba = useCallback(
    async (baba: ApiBabaSummary) => {
      const res = await answerOf(requests.forkBaba(api, baba.babaId))
      if (!res) {
        return
      }
      notify(`Forked ${babaName(baba)}${res.name ? ` as ${res.name}` : ""}`)
      await showOpened(res, baba.folder)
    },
    [answerOf, api, notify, showOpened],
  )

  const resetBaba = useCallback(
    async (babaId: string) => {
      const res = await answerOf(requests.resetBaba(api, babaId))
      if (!res) {
        return
      }
      notify(`Reset ${nameOf(babaId)}${res.canUndo ? ". Undo is in its menu" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, answerOf, api, nameOf, notify, refresh],
  )

  const undoBaba = useCallback(
    async (babaId: string) => {
      const res = await answerOf(requests.undoBaba(api, babaId))
      if (!res) {
        return
      }
      notify(`Put back an earlier state of ${nameOf(babaId)}${res.canUndo ? ". Undo again returns to the one before" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, answerOf, api, nameOf, notify, refresh],
  )

  /** Starts the baba again on the firmware at its path. */
  const reloadBaba = useCallback(
    async (babaId: string) => {
      addLoading(babaId)
      await answerOf(requests.reloadBaba(api, babaId))
      dropLoading(babaId)
      await refresh()
    },
    [addLoading, answerOf, api, dropLoading, refresh],
  )

  const redrawBaba = useCallback(
    async (babaId: string) => {
      const res = await answerOf(requests.redrawBaba(api, babaId))
      if (res?.problem) {
        notify(`${nameOf(babaId)}: ${res.problem}`)
      }
      await refresh()
    },
    [answerOf, api, nameOf, notify, refresh],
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
      const res = await answerOf(requests.renameBaba(api, babaId, { name: next }))
      rename(res ? res.name : baba.name)
    },
    [answerOf, api],
  )

  /** The voss put new code into an open baba. */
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
      keepScreen(activeId)
      dropUnread(activeId)
    }
  }, [activeId, dropUnread, keepScreen])

  useEffect(() => {
    const open = new Set(babas.filter(isOpen).map((b) => b.babaId))
    // A refresh racing the open can still report the baba asleep, so it counts as opening until its frame is ready too.
    for (const id of openingIds) {
      if (open.has(id) && readyIds.has(id)) {
        dropOpening(id)
      }
    }
    keepScreens((id) => open.has(id) || openingIds.has(id) || pendingIds.has(id) || closingIds.has(id))
  }, [babas, closingIds, dropOpening, keepScreens, openingIds, pendingIds, readyIds])

  // The address can name a sleeping baba, which wakes, or one that is gone, which leads to the palette.
  useEffect(() => {
    if (!activeId || openingIds.has(activeId) || closingIds.has(activeId)) {
      return
    }
    const baba = babas.find((b) => b.babaId === activeId)
    if (!baba) {
      navigate("/")
    } else if (baba.status === "asleep" && !reopened.current.has(activeId)) {
      reopened.current.add(activeId)
      void openBaba(baba)
    }
  }, [activeId, babas, closingIds, navigate, openBaba, openingIds])

  return {
    babas,
    screenIds,
    readyIds,
    pendingIds,
    closingIds,
    openingIds,
    startingKeys,
    loadingIds,
    unreadIds,
    receive,
    frameLoaded,
    wasReloaded,
    show,
    openBaba,
    newBaba,
    newBabaOfFile,
    forkBaba,
    closeBaba,
    deleteBaba,
    resetBaba,
    undoBaba,
    reloadBaba,
    redrawBaba,
    renameBaba,
  }
}

/** What the parts of the tab read of the babas, and can ask for. The rest is for whoever listens to the voss. */
export type Babas = Omit<ReturnType<typeof useBabas>, "receive" | "wasReloaded">
