// Shell notifications queue, shell-owned modal queue, expanded rail surface states, and iframe bridge guards.
import { expect, test } from "bun:test"
import { BRIDGE_VERSION, isChildMessage, isParentMessage } from "../../framework/shell/ui/bridge.ts"
import { enqueueModal, settleFrontModal, type ModalEntry } from "../../framework/shell/ui/modals.ts"
import {
  DEFAULT_DURATION_MS,
  dismissNotification,
  MAX_NOTIFICATIONS,
  pushNotification,
  shouldToastNotice,
  type NotificationItem,
} from "../../framework/shell/ui/notifications.ts"
import { markOf, standing } from "../../framework/shell/ui/rail.ts"

test("notifications queue trims empty text, coalesces rapid duplicates, caps at MAX_NOTIFICATIONS, and dismisses by id", () => {
  let list: NotificationItem[] = []

  list = pushNotification(list, { text: "   " }, 1, 1000)
  expect(list).toEqual([])

  list = pushNotification(list, { text: "Saved draft", from: "canvas", at: "/canvas" }, 1, 1000)
  expect(list).toHaveLength(1)
  expect(list[0]).toMatchObject({ id: 1, text: "Saved draft", tone: "info", from: "canvas", at: "/canvas", durationMs: DEFAULT_DURATION_MS })

  // Duplicate within coalesce window replaces earlier item instead of stacking.
  list = pushNotification(list, { text: "Saved draft", from: "canvas", at: "/canvas" }, 2, 1500)
  expect(list).toHaveLength(1)
  expect(list[0]!.id).toBe(2)

  // Fill past MAX_NOTIFICATIONS: oldest drops off.
  for (let i = 3; i <= 8; i++) list = pushNotification(list, { text: `Event ${i}`, tone: i === 8 ? "error" : "info" }, i, 2000 + i * 2000)
  expect(list).toHaveLength(MAX_NOTIFICATIONS)
  expect(list.map((x) => x.id)).toEqual([5, 6, 7, 8])
  expect(list.at(-1)!.durationMs).toBe(6_500)

  list = dismissNotification(list, 6)
  expect(list.map((x) => x.id)).toEqual([5, 7, 8])
})

test("shouldToastNotice skips non-highlighted notices from the person's own direct calls", () => {
  expect(shouldToastNotice({ cause: { actor: "person", call: true } })).toBe(false)
  expect(shouldToastNotice({ cause: { actor: "person", call: true }, highlight: true })).toBe(true)
  expect(shouldToastNotice({ cause: { actor: "person", call: false } })).toBe(true)
  expect(shouldToastNotice({ cause: { actor: "agent", call: true } })).toBe(true)
  expect(shouldToastNotice({ cause: { actor: "world", call: false } })).toBe(true)
})

test("shell modal queue enqueues FIFO and resolves confirmations cleanly", () => {
  const results: boolean[] = []
  let queue: ModalEntry[] = []

  queue = enqueueModal(queue, { id: 1, options: { title: "Delete item?", destructive: true }, resolve: (v) => results.push(v) })
  queue = enqueueModal(queue, { id: 2, options: { title: "Restart?" }, resolve: (v) => results.push(v) })
  expect(queue).toHaveLength(2)

  queue = settleFrontModal(queue, true)
  expect(results).toEqual([true])
  expect(queue.map((m) => m.id)).toEqual([2])

  queue = settleFrontModal(queue, false)
  expect(results).toEqual([true, false])
  expect(queue).toEqual([])
})

test("rail marks prioritize broken over starting over busy", () => {
  expect(markOf({})).toBeUndefined()
  expect(markOf({ busy: true })).toBe("busy")
  expect(markOf({ starting: true, busy: true })).toBe("starting")
  expect(markOf({ broken: "crash", starting: true, busy: true })).toBe("broken")
  expect(standing({ broken: "crash", busy: true })).toEqual(["Broken", "Working"])
})

test("iframe bridge type guards validate version and message shape", () => {
  expect(isParentMessage({ babaBridge: BRIDGE_VERSION, kind: "confirm-result", requestId: "c-1", confirmed: true })).toBe(true)
  expect(isParentMessage({ babaBridge: 2, kind: "sync" })).toBe(false)
  expect(isChildMessage({ babaBridge: BRIDGE_VERSION, kind: "notify", input: { text: "hi" } })).toBe(true)
  expect(isChildMessage({ kind: "ready" })).toBe(false)
})
