// Small marks shared by the views: a place's square and name, a session's avatar and title, a program's launcher, the dot of unseen work, and a link inside the HUD

import { useMemo } from "react"
import type { ComponentProps, CSSProperties } from "react"
import { PlusIcon } from "lucide-react"
import type { SessionSummary } from "../contracts/index.ts"
import { AVATAR_OUTLINE, AVATAR_RADIUS, avatarShape } from "../core/avatar.ts"
import { isModifiedClick } from "../core/keys.ts"
import type { Place } from "../core/places.ts"
import { formatRoute } from "../core/routes.ts"
import type { HudRoute } from "../core/routes.ts"
import { titleOf } from "../core/sessions.ts"
import { cn } from "../ui/cn.ts"
import { useHud } from "./context.ts"

/** Filled for a main checkout or a plain directory, outlined for a linked worktree. */
export function PlaceMark({ place }: { readonly place: Place }) {
  return (
    <span
      aria-hidden
      data-slot="place-mark"
      style={place.hue === null ? undefined : ({ "--hue": place.hue } as CSSProperties)}
      className={cn(
        "size-2 shrink-0 rounded-[2.5px] border-[1.5px]",
        place.hue === null ? "border-subtle-foreground" : "border-(--place)",
        !place.isLinked && (place.hue === null ? "bg-subtle-foreground" : "bg-(--place)"),
        place.isMissing && "opacity-40",
      )}
    />
  )
}

export function PlaceName({ place, className, branchClassName }: { readonly place: Place; readonly className?: string; readonly branchClassName?: string }) {
  return (
    <span className={cn("truncate", className)}>
      {place.name}
      {place.branch && <span className={cn("text-muted-foreground", branchClassName)}> {place.branch}</span>}
    </span>
  )
}

/** The picture that follows from a session's id. */
export function SessionAvatar({ sessionId, className }: { readonly sessionId: string; readonly className?: string }) {
  const { hue, isDeep, path, cut } = useMemo(() => avatarShape(sessionId), [sessionId])

  return (
    <svg
      aria-hidden
      data-slot="session-avatar"
      data-deep={isDeep || undefined}
      viewBox={`${-AVATAR_RADIUS} ${-AVATAR_RADIUS} ${AVATAR_RADIUS * 2} ${AVATAR_RADIUS * 2}`}
      style={{ "--hue": hue } as CSSProperties}
      className={cn("size-4 shrink-0", className)}
    >
      <circle r={AVATAR_RADIUS} fill="var(--disc)" />
      <path d={path} fill="var(--shape)" stroke="var(--shape)" strokeWidth={AVATAR_OUTLINE} strokeLinejoin="round" />
      {cut && <path d={cut} fill="var(--disc)" />}
    </svg>
  )
}

/** A session: its avatar and its title. */
export const SessionName = ({ session, className }: { readonly session: SessionSummary; readonly className?: string }) => (
  <span data-slot="session-name" className={cn("flex min-w-0 items-center gap-2", className)}>
    <SessionAvatar sessionId={session.sessionId} />
    <span className="truncate">{titleOf(session)}</span>
  </span>
)

/** A program to start. It has a name and no picture. */
export const Launcher = ({ skill, className }: { readonly skill: string; readonly className?: string }) => (
  <span
    data-slot="launcher"
    className={cn("inline-flex h-6 max-w-full min-w-0 shrink-0 items-center gap-1 rounded-full border border-border bg-card pr-2.5 pl-1.5 text-sm text-muted-foreground", className)}
  >
    <PlusIcon aria-hidden className="size-3! shrink-0 opacity-70" />
    <span className="truncate">{skill}</span>
  </span>
)

export function UnseenDot({ className }: { readonly className?: string }) {
  return <span role="img" aria-label="New" data-slot="unseen" className={cn("size-1.5 shrink-0 rounded-full bg-selection", className)} />
}

/** A plain link, so that a click with a modifier key opens another tab. */
export function RouteLink({ to, ...props }: Omit<ComponentProps<"a">, "href" | "onClick"> & { readonly to: HudRoute }) {
  const { navigate } = useHud()

  return (
    <a
      {...props}
      href={formatRoute(to)}
      onClick={(event) => {
        if (isModifiedClick(event)) return
        event.preventDefault()
        navigate(to)
      }}
    />
  )
}
