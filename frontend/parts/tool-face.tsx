// The face of a tool: the image of its firmware, which is the left half of the face of its babas, and its name

import { cn } from "babavoss/ui"
import type { ToolEntry } from "../core/tool-entry.ts"

/** One half of a baba's face. */
export const FACE_IMAGE = "aspect-square h-full bg-foreground/10 object-cover"

export function FirmwareAvatar({ src, className }: { readonly src: string; readonly className?: string }) {
  return <img alt="" aria-hidden draggable={false} data-slot="firmware-avatar" src={src} className={cn("shrink-0 rounded-l-full", FACE_IMAGE, className)} />
}

export function ToolFace({ entry, wide = false }: { readonly entry: ToolEntry; readonly wide?: boolean }) {
  return (
    <>
      <FirmwareAvatar src={entry.avatar} className="h-5" />
      <span className={cn("truncate", wide && "w-24 shrink-0 font-medium")}>{entry.tool}</span>
    </>
  )
}
