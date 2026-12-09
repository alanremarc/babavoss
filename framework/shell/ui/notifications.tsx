// Shell-level toast stack: displays surface notices, refused actions, process events, and useShell().notify() calls.
import { AlertTriangleIcon, CheckCircle2Icon, CircleAlertIcon, InfoIcon, XIcon } from "lucide-react"
import { cn } from "../../kit/cn.ts"
import type { Rail } from "../settings/src/settings.ts"
import type { NotificationItem, NotificationTone } from "./notifications.ts"

const TONE_ICON: Record<NotificationTone, typeof InfoIcon> = {
  info: InfoIcon,
  success: CheckCircle2Icon,
  warning: AlertTriangleIcon,
  error: CircleAlertIcon,
}

const TONE_CLASS: Record<NotificationTone, string> = {
  info: "text-primary",
  success: "text-success",
  warning: "text-warning",
  error: "text-destructive",
}

/** Floating toast stack positioned away from the rail, never blocking page interaction outside individual cards. */
export function Notifications({
  items,
  railSide,
  onDismiss,
  onGo,
}: {
  items: readonly NotificationItem[]
  railSide: Rail["side"]
  onDismiss: (id: number) => void
  onGo: (at: string) => void
}) {
  if (!items.length) return null

  return (
    <div
      data-slot="shell-notifications"
      aria-live="polite"
      aria-label="Notifications"
      className={cn(
        "pointer-events-none fixed right-3 z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-1.5",
        railSide === "bottom" ? "top-3" : "bottom-3"
      )}
    >
      {items.map((item) => {
        const Icon = TONE_ICON[item.tone]

        return (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            data-tone={item.tone}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-border/80 bg-popover/95 px-3 py-2 text-popover-foreground shadow-md backdrop-blur-md animate-in fade-in-0 slide-in-from-bottom-2 duration-150 motion-reduce:animate-none"
          >
            <Icon className={cn("mt-0.5 size-4 shrink-0", TONE_CLASS[item.tone])} aria-hidden />
            <div className="min-w-0 flex-1">
              {(item.title || item.from) && (
                <div className="flex items-center gap-1.5 text-meta font-medium text-foreground">
                  {item.title && <span className="truncate">{item.title}</span>}
                  {item.from && <span className="truncate text-muted-foreground">{item.title ? `· ${item.from}` : item.from}</span>}
                </div>
              )}
              <p className="text-meta text-popover-foreground/90">{item.text}</p>
              {item.at && (
                <button
                  type="button"
                  onClick={() => {
                    onGo(item.at!)
                    onDismiss(item.id)
                  }}
                  className="mt-1 cursor-pointer text-meta font-medium text-primary hover:underline"
                >
                  View
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => onDismiss(item.id)}
              className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          </div>
        )
      })}
    </div>
  )
}
