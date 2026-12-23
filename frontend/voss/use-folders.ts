// Folders of this computer, for whoever adds a home: those that look like one, and the one a typed path leads to

import { useEffect, useState } from "react"
import type { ApiFsBrowseResponse, ApiFsDiscoverResponse } from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"
import { browseFolder, discoverFolders } from "./requests.ts"

/** Folders on this computer that look like homes, read once. Null until known. */
export function useFound(api: VossApi): ApiFsDiscoverResponse | null {
  const [found, setFound] = useState<ApiFsDiscoverResponse | null>(null)

  useEffect(() => {
    let gone = false
    discoverFolders(api).then(
      (res) => !gone && setFound(res),
      () => !gone && setFound({ userHomeDir: "", nativePickerSupported: false, homes: [] }),
    )

    return () => {
      gone = true
    }
  }, [api])

  return found
}

/** The folder a path in the field leads to. While the next one is read, the last one stays and is `stale`. */
export function useFolder(api: VossApi, path: string | null): { readonly folder: ApiFsBrowseResponse | null; readonly stale: boolean } {
  const [read, setRead] = useState<{ readonly path: string; readonly folder: ApiFsBrowseResponse } | null>(null)

  useEffect(() => {
    if (path === null) {
      setRead(null)

      return
    }
    let stale = false
    const timer = setTimeout(() => {
      browseFolder(api, path).then(
        (folder) => !stale && setRead({ path, folder }),
        () => {},
      )
    }, 60)

    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [api, path])

  return { folder: read?.folder ?? null, stale: path !== null && read?.path !== path }
}
