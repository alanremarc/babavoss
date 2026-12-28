// Stable two-tone identity shared by the library, strip and private notebook.
import type { CSSProperties } from "react"
import { useMemo } from "react"
import { AVATAR_RADIUS, AVATAR_OUTLINE, avatarShape } from "../core/avatar.ts"
import { cn } from "./cn.ts"
export function Mark({ id, className }: { id: string; className?: string }) {
  const { hue, isDeep, path, cut } = useMemo(() => avatarShape(id), [id])
  return (
    <svg
      aria-hidden
      data-slot="session-avatar"
      data-deep={isDeep || undefined}
      viewBox={[-AVATAR_RADIUS, -AVATAR_RADIUS, 2 * AVATAR_RADIUS, 2 * AVATAR_RADIUS].join(" ")}
      style={{ "--hue": hue } as CSSProperties}
      className={cn("size-4 shrink-0", className)}
    >
      <circle r={AVATAR_RADIUS} fill="var(--disc)" />
      <path d={path} fill="var(--shape)" stroke="var(--shape)" strokeWidth={AVATAR_OUTLINE} strokeLinejoin="round" />
      {cut && <path d={cut} fill="var(--disc)" />}
    </svg>
  )
}
