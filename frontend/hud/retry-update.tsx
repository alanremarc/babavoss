// Tries a failed update of a baba again

import { cn } from "babavoss/ui"
import { RING } from "../parts/ring.ts"
import { useStudio } from "../tab/context.ts"

export function RetryUpdate({ babaId }: { readonly babaId: string }) {
  const { loadingIds, reloadBaba } = useStudio()
  const retrying = loadingIds.has(babaId)

  return (
    <button
      type="button"
      data-action="retry-update"
      disabled={retrying}
      onClick={() => void reloadBaba(babaId)}
      className={cn("shrink-0 cursor-pointer rounded-[3px] text-foreground underline-offset-2 hover:underline disabled:text-muted-foreground", RING)}
    >
      {retrying ? "Trying again" : "Try again"}
    </button>
  )
}
