// Small marks shared by the views: a session's status dot, an avatar, and a link inside the HUD

import type { ComponentProps, ReactNode } from "react"
import type { SessionStatus } from "../contracts/index.ts"
import { isModifiedClick } from "../core/keys.ts"
import { formatRoute } from "../core/routes.ts"
import type { HudRoute } from "../core/routes.ts"
import { cn } from "../ui/cn.ts"
import { useHud } from "./context.ts"

const DOT: Readonly<Record<SessionStatus, string>> = {
  active: "bg-success",
  idle: "bg-foreground/25",
  error: "bg-destructive",
}

export function StatusDot({ status, className }: { readonly status: SessionStatus; readonly className?: string }) {
  return <span data-slot="status-dot" data-status={status} title={status} className={cn("size-1.5 shrink-0 rounded-full", DOT[status], className)} />
}

export function Avatar({ src, fallback }: { readonly src: string | undefined; readonly fallback: ReactNode }) {
  return (
    <span aria-hidden className="grid size-4 shrink-0 place-items-center text-muted-foreground [&_svg]:size-3.5">
      {src ? <img src={src} alt="" className="size-4 rounded-sm object-contain" /> : fallback}
    </span>
  )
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
