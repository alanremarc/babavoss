// Adding a home, in the sheet of the voss: folders that look like one, a walk through all folders, and the system's own dialog

import { useState } from "react"
import { CornerLeftUpIcon, FolderIcon, FolderOpenIcon, FolderSearchIcon, PlusIcon } from "lucide-react"
import type { ApiHomeSummary } from "../../sdk/contracts/index.ts"
import { folderDetail, folderQuery, isPathQuery, placeParts, placeRows } from "../core/homes.ts"
import { errorText } from "../core/words.ts"
import type { VossApi } from "../voss/connection.ts"
import { addHome, pickFolder } from "../voss/requests.ts"
import { useFolder, useFound } from "../voss/use-folders.ts"
import { PlaceName, placeMark, type Row } from "./home-row.tsx"

export function useAddHome({
  api,
  homes,
  query,
  onType,
  onOpen,
  onProblem,
}: {
  readonly api: VossApi
  /** The homes in the list already. */
  readonly homes: readonly ApiHomeSummary[]
  readonly query: string
  /** Puts a text into the field of the sheet. */
  readonly onType: (text: string) => void
  readonly onOpen: (home: ApiHomeSummary) => void
  readonly onProblem: (text: string | null) => void
}) {
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const found = useFound(api)
  const { folder, stale } = useFolder(api, isPathQuery(query) ? query.trim() : null)
  const listed = new Map(homes.map((p) => [p.path, p]))

  const add = async (key: string, path: string, name?: string) => {
    const known = listed.get(path)
    if (known) {
      onOpen(known)

      return
    }
    setBusyKey(key)
    onProblem(null)
    try {
      onOpen(await addHome(api, path, name))
    } catch (err) {
      onProblem(errorText(err))
      setBusyKey(null)
    }
  }

  const askSystem = async () => {
    setBusyKey("system")
    onProblem(null)
    try {
      const picked = await pickFolder(api)
      if (picked.path) {
        await add("system", picked.path)
      } else if (!picked.supported) {
        onProblem(picked.message ?? "This computer has no folder dialog to open")
      }
    } catch (err) {
      onProblem(errorText(err))
    } finally {
      setBusyKey(null)
    }
  }

  const missing = (found?.homes ?? []).filter((entry) => !listed.has(entry.path))
  /** Homes on this computer that are not in the list yet. */
  const foundRows = (note?: string): readonly Row[] =>
    placeRows(missing, query).map(({ place, nested }) => ({
      key: place.path,
      mark: placeMark(place, false),
      label: <PlaceName place={place} nested={nested} />,
      note,
      detail: folderDetail(place),
      nested,
      run: () => void add(place.path, place.path, place.name),
      enter: () => onType(folderQuery(place.path, found?.userHomeDir ?? "")),
    }))

  const folderRows = (): readonly Row[] => {
    if (!folder) {
      return []
    }
    const { current, entries, userHomeDir, parentDir, prefix } = folder

    return [
      ...(current && !prefix
        ? [
            {
              key: "here",
              mark: listed.has(current.path) ? <FolderOpenIcon /> : <PlusIcon />,
              label: `${listed.has(current.path) ? "Open" : "Add"} ${placeParts(current).name}`,
              detail: folderDetail(current),
              run: () => void add("here", current.path, current.name),
            },
          ]
        : []),
      ...(parentDir && !prefix
        ? [
            {
              key: "up",
              mark: <CornerLeftUpIcon />,
              label: "Up",
              detail: folderQuery(parentDir, userHomeDir),
              quiet: true,
              run: () => onType(folderQuery(parentDir, userHomeDir)),
            },
          ]
        : []),
      ...entries.map((entry): Row => {
        const enter = () => onType(folderQuery(entry.path, userHomeDir))
        const isHome = entry.isGit || entry.babaCount > 0 || entry.skillCount > 0
        const known = listed.has(entry.path)

        return {
          key: entry.path,
          mark: isHome ? placeMark(entry, known) : <FolderIcon />,
          label: isHome ? <PlaceName place={entry} nested={false} /> : entry.name,
          note: isHome ? (known ? "open" : "add") : undefined,
          detail: folderDetail(entry),
          run: isHome ? () => void add(entry.path, entry.path, entry.name) : enter,
          enter,
        }
      }),
    ]
  }

  const browseRow: Row = {
    key: "browse",
    mark: <FolderSearchIcon />,
    label: "Browse folders",
    detail: "Or type a path, like ~/Work",
    quiet: true,
    run: () => onType("~/"),
  }
  const systemRow: Row = {
    key: "system",
    mark: <FolderOpenIcon />,
    label: "Choose in the system dialog",
    detail: "Opens this computer's own folder dialog",
    quiet: true,
    run: () => void askSystem(),
  }

  return {
    /** The row that waits for the voss. */
    busyKey,
    /** The computer was searched for homes. */
    searched: found !== null,
    missing: missing.length,
    folder,
    /** The folder still belongs to the path before. */
    stale,
    foundRows,
    folderRows,
    browseRow,
    byHand: [browseRow, ...(found?.nativePickerSupported ? [systemRow] : [])],
  }
}
