// What the voss holds, for the palette: every home, its babas and its firmware, and the worktrees nobody opened yet

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { ApiSkillSummary, ApiWorktree, StudioBootstrap, StudioEvent } from "../../sdk/contracts/index.ts"
import { type SkillEntry, skillEntriesOf } from "../core/skill-entry.ts"
import type { VossApi } from "./connection.ts"
import { eventOf, openEvents } from "./events.ts"
import { listAllBabas, listFirmware, listHomes } from "./requests.ts"

/** Reads the voss while `active`, and keeps what it read last. Whoever listens to the voss tells it what it `hear`s. */
export function useVoss(bootstrap: StudioBootstrap, api: VossApi, active: boolean) {
  const [homes, setHomes] = useState(bootstrap.initial.homes)
  const [worktrees, setWorktrees] = useState<readonly ApiWorktree[]>([])
  const [babas, setBabas] = useState(bootstrap.initial.babas)
  const [skills, setSkills] = useState<ReadonlyMap<string, readonly ApiSkillSummary[]>>(new Map())
  /** Homes whose firmware was read, in one text. */
  const readFor = useRef("")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const refresh = useCallback(async () => {
    try {
      const [listed, all] = await Promise.all([listHomes(api), listAllBabas(api)])
      if (Array.isArray(all?.babas)) {
        setBabas(all.babas)
      }
      if (!Array.isArray(listed?.homes)) {
        return
      }
      setHomes(listed.homes)
      setWorktrees(listed.worktrees ?? [])
      const slugs = listed.homes.filter((home) => home.exists).map((home) => home.slug)
      if (readFor.current !== slugs.join(" ")) {
        readFor.current = slugs.join(" ")
        setSkills(new Map(await Promise.all(slugs.map(async (slug) => [slug, (await listFirmware(api, slug)).skills ?? []] as const))))
      }
    } catch {
      // A lost voss is said elsewhere, and its return reads the list again.
      readFor.current = ""
    }
  }, [api])

  const hear = useCallback(
    (event: StudioEvent) => {
      if (event.type === "audit_event" || event.type === "calls_changed") {
        return
      }
      if (event.type === "skills_changed" || event.type === "homes_changed") {
        readFor.current = ""
      }
      // A burst of reports is read once.
      clearTimeout(timer.current)
      timer.current = setTimeout(() => void refresh(), 80)
    },
    [refresh],
  )

  useEffect(() => {
    if (active) {
      // Firmware may have been built since the last look.
      readFor.current = ""
      void refresh()
    }

    return () => clearTimeout(timer.current)
  }, [active, refresh])

  const firmware = useMemo<ReadonlyMap<string, readonly SkillEntry[]>>(
    () => new Map([...skills].map(([slug, list]) => [slug, skillEntriesOf(list, [], [])])),
    [skills],
  )

  return { homes, worktrees, babas, firmware, refresh, hear }
}

/** What `useVoss` read, without the ways to read it again. */
export type VossHoldings = Pick<ReturnType<typeof useVoss>, "homes" | "worktrees" | "babas" | "firmware">

/** A tab inside a home hears only that home, so while its palette is open it listens to the whole voss too. */
export function useVossStream(token: string, active: boolean, hear: (event: StudioEvent) => void): void {
  useEffect(() => {
    if (!active) {
      return
    }
    const stream = openEvents(token)
    stream.onmessage = (frame) => {
      const event = eventOf(frame)
      if (event) {
        hear(event)
      }
    }

    return () => stream.close()
  }, [active, hear, token])
}
