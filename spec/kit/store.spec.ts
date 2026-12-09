// Selector-based surface UI store (`createStore`) and route pattern matcher (`matchRoute`).
import { expect, test } from "bun:test"
import { createStore } from "../../framework/kit/store.ts"
import { matchRoute } from "../../framework/shell/ui/tab.tsx"

test("createStore updates slices, skips no-op patches, notifies subscribers, and resets cleanly", () => {
  const store = createStore({ tool: "select" as "select" | "pan", zoom: 1, query: "" })
  let notifications = 0
  const off = store.subscribe(() => notifications++)

  expect(store.get()).toEqual({ tool: "select", zoom: 1, query: "" })

  // No-op patch does not notify.
  store.set({ tool: "select" })
  expect(notifications).toBe(0)

  store.set({ tool: "pan" })
  expect(store.get().tool).toBe("pan")
  expect(notifications).toBe(1)

  store.set((prev) => ({ zoom: prev.zoom * 2 }))
  expect(store.get().zoom).toBe(2)
  expect(notifications).toBe(2)

  store.reset()
  expect(store.get()).toEqual({ tool: "select", zoom: 1, query: "" })
  expect(notifications).toBe(3)

  off()
  store.set({ query: "abc" })
  expect(notifications).toBe(3)
})

test("matchRoute matches root, exact paths, and parameterized segments with URI decoding", () => {
  expect(matchRoute("/", "/")).toEqual({})
  expect(matchRoute("/items", "/")).toBeNull()
  expect(matchRoute("/files/tracked/hello%20world", "/files/:source/:name")).toEqual({
    source: "tracked",
    name: "hello world",
  })
  expect(matchRoute("/files/tracked/hello/sections/intro/", "/files/:source/:name/sections/:section")).toEqual({
    source: "tracked",
    name: "hello",
    section: "intro",
  })
  expect(matchRoute("/files/tracked", "/files/:source/:name")).toBeNull()
  expect(matchRoute("/other/tracked/hello", "/files/:source/:name")).toBeNull()
})
