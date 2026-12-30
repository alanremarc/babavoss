// Stable two-tone identity shared by the library, stack and babas.
import type { CSSProperties } from "react"
import { useMemo } from "react"
import { AVATAR_RADIUS, AVATAR_OUTLINE, avatarShape } from "../core/avatar.ts"
import { HOME_ID } from "../contracts/library.ts"
import { cn } from "./cn.ts"
export function VossMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      data-slot="voss-mark"
      viewBox="0 0 44 44"
      className={cn("size-4 shrink-0 fill-current", className)}
    >
      <circle cx="22" cy="22" r="22" />
      <g className="fill-background">
        <circle cx="14" cy="22" r="5.5" />
        <circle cx="30" cy="22" r="5.5" />
      </g>
    </svg>
  )
}

/** The avatar of another baba by its id, such as in a row that opens it. The HUD shows the one of the open baba. */
export function Mark({ id, className }: { id: string; className?: string }) {
  if (id === HOME_ID) return <VossMark className={className} />
  return <GeneratedMark id={id.split("@")[0]!} className={className} />
}

function GeneratedMark({ id, className }: { id: string; className?: string }) {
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
