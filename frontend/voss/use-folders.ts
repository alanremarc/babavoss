// The folders of the voss, the worktrees beside them, and the skills of those the person looks at

import { useCallback, useEffect, useRef, useState } from "react"
import type { StudioInitialState } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { type FolderSkills, listFolders, readFolderSkills } from "./requests.ts"

/** Skills are read once per folder, and again after `forget`. */
export function useFolders(api: VossApi, initial: StudioInitialState, here: string | null) {
  const [{ folders, worktrees }, setListed] = useState({ folders: initial.folders, worktrees: initial.worktrees })
  const [skills, setSkills] = useState<ReadonlyMap<string, FolderSkills>>(
    () => new Map(initial.homeDir ? [[initial.homeDir, { skills: initial.skills, promptware: initial.promptware?.skills ?? [] }]] : []),
  )
  const hereRef = useRef(here)
  hereRef.current = here
  /** Every folder is listed somewhere, so the skills of all are wanted. */
  const everyRef = useRef(false)
  /** Folders whose skills were read since they last changed. */
  const freshRef = useRef(new Set(skills.keys()))

  const look = useCallback(
    async (path: string) => {
      if (freshRef.current.has(path)) {
        return
      }
      const fresh = freshRef.current
      fresh.add(path)
      try {
        const read = await readFolderSkills(api, path)
        setSkills((cur) => new Map(cur).set(path, read))
      } catch {
        fresh.delete(path)
      }
    },
    [api],
  )

  const refresh = useCallback(async () => {
    const listed = await listFolders(api, hereRef.current)
    setListed(listed)
    const wanted = listed.folders.filter((folder) => !folder.missing && (everyRef.current || folder.path === hereRef.current))
    await Promise.all(wanted.map((folder) => look(folder.path)))
  }, [api, look])

  /** The skills of every folder may have changed. */
  const forget = useCallback(() => {
    freshRef.current = new Set()
  }, [])

  /** Reads the skills of every folder too, for as long as all of them are listed. */
  const lookEverywhere = useCallback(
    (every: boolean) => {
      everyRef.current = every
      if (every) {
        // Firmware may have been built since the last look.
        forget()
        void refresh().catch(() => {})
      }
    },
    [forget, refresh],
  )

  useEffect(() => {
    void refresh().catch(() => {})
  }, [here, refresh])

  return { folders, worktrees, skills, look, lookEverywhere, refresh, forget }
}
