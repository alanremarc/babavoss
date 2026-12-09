// Tests for the kit's widget inspector port registry (`framework/kit/inspector.ts`): registration order, live updates,
// subscriber notifications, declarative control invocation, and cleanup on unmount.
import { afterEach, expect, test } from "bun:test"
import {
  invokeInspectorControl,
  registerInspector,
  snapshotInspectors,
  subscribeInspectors,
  unregisterInspector,
} from "../../framework/kit/inspector.ts"

afterEach(() => {
  for (const widget of snapshotInspectors()) unregisterInspector(widget.id)
})

test("registerInspector preserves mount order, notifies subscribers, invokes controls, and cleans up on unregister", () => {
  let notifications = 0
  const unsub = subscribeInspectors(() => notifications++)
  const calls: { controlId: string; value?: string | boolean }[] = []

  const offA = registerInspector(
    {
      id: "stage",
      name: "Canvas Stage",
      slot: "content/stage",
      summary: "WebGL2 viewport · 640×480",
      facts: { mode: "dark", fps: 60 },
      handles: ["tune"],
      controls: [{ id: "pause", kind: "toggle", label: "Paused", value: false }],
    },
    (controlId, value) => calls.push({ controlId, value })
  )
  const offB = registerInspector({
    id: "tree",
    name: "Asset Tree",
    slot: "sidebar/tree",
    summary: "3 shaders",
  })

  expect(snapshotInspectors().map((w) => w.id)).toEqual(["stage", "tree"])
  expect(snapshotInspectors()[0]).toMatchObject({
    id: "stage",
    name: "Canvas Stage",
    slot: "content/stage",
    summary: "WebGL2 viewport · 640×480",
    facts: { mode: "dark", fps: 60 },
    handles: ["tune"],
  })
  expect(notifications).toBe(2)

  // Updating preserves original order.
  registerInspector({
    id: "stage",
    name: "Canvas Stage",
    slot: "content/stage",
    summary: "WebGL2 viewport · 720×500",
  })
  expect(snapshotInspectors().map((w) => w.id)).toEqual(["stage", "tree"])
  expect(snapshotInspectors()[0]!.summary).toBe("WebGL2 viewport · 720×500")

  // Invoking controls routes back to the latest registered handler.
  registerInspector(
    {
      id: "stage",
      name: "Canvas Stage",
      summary: "Updated",
    },
    (controlId, value) => calls.push({ controlId, value })
  )
  expect(invokeInspectorControl("stage", "pause", true)).toBe(true)
  expect(invokeInspectorControl("missing", "pause")).toBe(false)
  expect(calls).toEqual([{ controlId: "pause", value: true }])

  offB()
  expect(snapshotInspectors().map((w) => w.id)).toEqual(["stage"])
  offA()
  unregisterInspector("stage")
  expect(snapshotInspectors()).toEqual([])
  unsub()
})
