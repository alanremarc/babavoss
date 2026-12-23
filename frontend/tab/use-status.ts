// The status of the voss as this tab knows it, and what the person does to the voss: start it by itself or not, and restart it

import { useCallback, useState } from "react"
import type { ApiServiceActionResponse, ApiStatusResponse } from "../../sdk/contracts/index.ts"
import type { VossApi } from "../voss/connection.ts"
import { changeService, readStatus, restart } from "../voss/requests.ts"

export function useStatus({
  initial,
  api,
  notify,
  recover,
}: {
  readonly initial: ApiStatusResponse | null
  readonly api: VossApi
  readonly notify: (text: string) => void
  /** Waits for the voss that takes over, then loads the tab again. */
  readonly recover: (opts: { forceReload: boolean; requireNewBoot: boolean }) => Promise<void>
}) {
  const [status, setStatus] = useState(initial)

  const refreshStatus = useCallback(async (): Promise<ApiStatusResponse | null> => {
    try {
      const next = await readStatus(api)
      if (next) {
        setStatus(next)
      }

      return next
    } catch {
      return null
    }
  }, [api])

  const waitForVossAndReload = useCallback(() => recover({ forceReload: true, requireNewBoot: true }), [recover])

  const installVossService = useCallback(async (): Promise<ApiServiceActionResponse> => {
    const res = await changeService(api, "install")

    if (res.ok && res.handingOff) {
      notify("Switching to the voss that starts by itself…")
      void waitForVossAndReload()
    } else if (res.ok) {
      notify("The voss now starts by itself")
      await refreshStatus()
    }

    return res
  }, [api, notify, refreshStatus, waitForVossAndReload])

  const removeVossService = useCallback(async (): Promise<ApiServiceActionResponse> => {
    const res = await changeService(api, "remove")

    if (res.ok) {
      notify("The voss no longer starts by itself")
      await refreshStatus()
    }

    return res
  }, [api, notify, refreshStatus])

  const restartVoss = useCallback(async () => {
    const res = await restart(api)

    notify(res.message || "Restarting the voss…")
    void waitForVossAndReload()
  }, [api, notify, waitForVossAndReload])

  return { status, setStatus, refreshStatus, installVossService, removeVossService, restartVoss }
}
