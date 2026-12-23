// The babas of one home as this tab holds them: which are listed, on their way in or out, or changed, and what the person does to them

import { useCallback, useEffect, useRef, useState } from "react"
import type { ApiBabaSummary, ApiOpenBabaResponse, StudioBootstrap } from "../../sdk/contracts/index.ts"
import { babaName, isOpen } from "../core/babas.ts"
import { babaPlace } from "../core/studio-routes.ts"
import { errorText } from "../core/words.ts"
import type { VossApi } from "../voss/connection.ts"
import * as requests from "../voss/requests.ts"
import { useIds } from "./use-ids.ts"
import { useScreens } from "./use-screens.ts"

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
  } = useScreens({ slug, port: bootstrap.port })
  /** Asked for by id, and not in view yet. */
  const [pendingIds, addPending, dropPending] = useIds()
  const [closingIds, addClosing, dropClosing] = useIds()
  /** Skills whose new baba is on its way. */
  const [openingSkills, addOpeningSkill, dropOpeningSkill] = useIds()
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
    async (res: ApiOpenBabaResponse) => {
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
          : [...cur, { babaId: res.babaId, skill: res.skill, homeDir, route: "/", saved: res.resumed, avatar: "", blueprintAvatar: "", ...opened }],
      )
      addOpening(res.babaId)
      keepScreen(res.babaId)
      addLoading(res.babaId)
      void refresh()
      setTimeout(() => dropOpening(res.babaId), 4_000)

      await whenReady(res.babaId)
      navigate(babaPlace(res.babaId))
    },
    [addLoading, addOpening, dropOpening, homeDir, keepScreen, navigate, refresh, whenReady],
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
        await showOpened(await requests.openBaba(api, slug, skill, babaId))
      } catch (err) {
        notify(errorText(err))
      } finally {
        end(key)
      }
    },
    [addOpeningSkill, addPending, api, dropOpeningSkill, dropPending, notify, show, showOpened, slug],
  )

  /** Makes a baba from a firmware file of this computer. */
  const giveFile = useCallback(
    async (file: string) => {
      try {
        await showOpened(await requests.giveFile(api, slug, file))
      } catch (err) {
        notify(errorText(err))
      }
    },
    [api, notify, showOpened, slug],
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
        const { saved } = await requests.closeBaba(api, slug, babaId)

        return { stays: saved }
      }),
    [api, leave, slug],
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

  const resetBaba = useCallback(
    async (babaId: string) => {
      const res = await answerOf(requests.resetBaba(api, slug, babaId))
      if (!res) {
        return
      }
      notify(`Reset ${nameOf(babaId)}${res.canUndo ? ". Undo is in its menu" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, answerOf, api, nameOf, notify, refresh, slug],
  )

  const undoBaba = useCallback(
    async (babaId: string) => {
      const res = await answerOf(requests.undoBaba(api, slug, babaId))
      if (!res) {
        return
      }
      notify(`Put back an earlier state of ${nameOf(babaId)}${res.canUndo ? ". Undo again returns to the one before" : ""}`)
      if (activeRef.current === babaId) {
        addLoading(babaId)
      }
      await refresh()
    },
    [addLoading, answerOf, api, nameOf, notify, refresh, slug],
  )

  /** Wakes the baba on its blueprint's code of now. A failed update is tried again the same way. */
  const reloadBaba = useCallback(
    async (babaId: string) => {
      addLoading(babaId)
      await answerOf(requests.reloadBaba(api, slug, babaId))
      dropLoading(babaId)
      await refresh()
    },
    [addLoading, answerOf, api, dropLoading, refresh, slug],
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
      const res = await answerOf(requests.renameBaba(api, babaId, { name: next, homeDir: baba.homeDir }))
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

  // The address can name a sleeping baba, which wakes, or one that is gone, which leads home.
  useEffect(() => {
    if (!activeId || openingIds.has(activeId) || closingIds.has(activeId)) {
      return
    }
    const baba = babas.find((b) => b.babaId === activeId)
    if (!baba) {
      navigate("/")
    } else if (baba.status === "asleep" && !reopened.current.has(activeId)) {
      reopened.current.add(activeId)
      void openBaba(baba.skill, activeId)
    }
  }, [activeId, babas, closingIds, navigate, openBaba, openingIds])

  return {
    babas,
    screenIds,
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
    giveFile,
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
