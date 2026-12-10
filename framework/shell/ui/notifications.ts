// Pure shell notification queue logic: tone classification, capped stack, rapid duplicate coalescing, and dismissal.
import type { Noticed } from "../../core/index.ts"
import { isPerson } from "../../core/session.ts"

export type NotificationTone = "info" | "success" | "warning" | "error"

export type NotificationInput = {
  title?: string
  text: string
  tone?: NotificationTone
  from?: string
  at?: string
  durationMs?: number
}

export type NotificationItem = {
  id: number
  title?: string
  text: string
  tone: NotificationTone
  from?: string
  at?: string
  durationMs: number
  createdAt: number
}

export const MAX_NOTIFICATIONS = 4
export const DEFAULT_DURATION_MS = 4_500
const COALESCE_MS = 1_200

/** Adds a notification to the stack, coalescing identical rapid repeats and capping at MAX_NOTIFICATIONS. */
export function pushNotification(
  list: readonly NotificationItem[],
  input: NotificationInput,
  id: number,
  now: number
): NotificationItem[] {
  const text = input.text.trim()

  if (!text) return [...list]

  const tone: NotificationTone = input.tone ?? "info"
  const durationMs = input.durationMs ?? (tone === "error" ? 6_500 : DEFAULT_DURATION_MS)
  const item: NotificationItem = {
    id,
    ...(input.title?.trim() && { title: input.title.trim() }),
    text,
    tone,
    ...(input.from && { from: input.from }),
    ...(input.at && { at: input.at }),
    durationMs,
    createdAt: now,
  }
  const filtered = list.filter(
    (existing) => !(existing.text === item.text && existing.from === item.from && existing.tone === item.tone && now - existing.createdAt <= COALESCE_MS)
  )

  return [...filtered, item].slice(-MAX_NOTIFICATIONS)
}

/** Removes one notification by id. */
export function dismissNotification(list: readonly NotificationItem[], id: number): NotificationItem[] {
  return list.filter((item) => item.id !== id)
}

/** Whether an SSE surface notice should toast in the shell: skips non-highlighted notices caused directly by the person's own call. */
export function shouldToastNotice(notice: Pick<Noticed, "cause" | "highlight">): boolean {
  if (notice.highlight) return true

  return !(notice.cause?.call && isPerson(notice.cause.actor))
}
