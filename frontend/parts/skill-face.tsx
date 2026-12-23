// The face of a skill: the image of its blueprint, which is the left half of the face of its babas, and its name

import { cn } from "babavoss/ui"
import type { SkillEntry } from "../core/skill-entry.ts"

/** One half of a baba's face. */
export const FACE_IMAGE = "aspect-square h-full bg-foreground/10 object-cover"

export function BlueprintAvatar({ src, className }: { readonly src: string; readonly className?: string }) {
  return <img alt="" aria-hidden draggable={false} data-slot="blueprint-avatar" src={src} className={cn("shrink-0 rounded-l-full", FACE_IMAGE, className)} />
}

export function SkillFace({ entry, wide = false }: { readonly entry: SkillEntry; readonly wide?: boolean }) {
  return (
    <>
      <BlueprintAvatar src={entry.avatar} className="h-5" />
      <span className={cn("truncate", wide && "w-24 shrink-0 font-medium")}>{entry.skill}</span>
    </>
  )
}
