// The face of a baba: a pill of two images, its firmware's on the left and its own on the right

import { cn } from "babavoss/ui"
import type { ApiBabaSummary } from "../../sdk/contracts/index.ts"
import { FACE_IMAGE } from "./tool-face.tsx"

/** What is known of a baba that may be gone: with its id and tool alone the voss still finds or draws both images. */
type Pictured = Pick<ApiBabaSummary, "babaId" | "tool"> &
  Partial<Pick<ApiBabaSummary, "folder" | "avatar" | "firmwareAvatar">>

function firmwareAvatar({ babaId, tool, folder }: Pictured): string {
  return `/__avatar/firmware/${tool}.svg?${new URLSearchParams({ ...(folder ? { folder } : {}), baba: babaId })}`
}

/** Give it a height; it is twice as wide. */
export function BabaAvatar({ baba, muted = false, className }: { readonly baba: Pictured; readonly muted?: boolean; readonly className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="baba-avatar"
      className={cn("flex aspect-[2/1] shrink-0 overflow-hidden rounded-full", muted && "opacity-55 saturate-[0.4]", className)}
    >
      <img alt="" draggable={false} src={baba.firmwareAvatar || firmwareAvatar(baba)} className={FACE_IMAGE} />
      <img alt="" draggable={false} src={baba.avatar || `/__avatar/babas/${baba.babaId}.svg`} className={FACE_IMAGE} />
    </span>
  )
}
