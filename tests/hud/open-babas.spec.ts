// The open list records URL identity independently of mounted documents.
import { expect, test } from "bun:test"
import { activate, close, lastOpen, restoreOpen } from "../../hud/core/open-babas.ts"

const open = (...urls: string[]) => urls.reduce(activate, restoreOpen(null))
const urls = (stack: ReturnType<typeof open>) => stack.views.map((view) => view.url)

test("moving around inside a baba keeps its entry and its place in the list", () => {
  const stack = open("/atlas", "/atlas/files?a=1", "/atlas@work/files", "/atlas/files?a=1", "/atlas/files?a=2")
  expect(urls(stack)).toEqual(["/atlas/files?a=2", "/atlas@work/files"])
  expect(stack.current).toBe("/atlas/files?a=2")
})

test("two views of one baba stay open when each was opened from elsewhere", () => {
  const stack = open("/atlas/issues?issue=19", "/", "/atlas/issues?issue=20")
  expect(urls(stack)).toEqual(["/atlas/issues?issue=19", "/atlas/issues?issue=20"])
  expect(urls(activate(stack, "/atlas/issues?issue=19"))).toEqual(urls(stack))
  // The plain address returns to the entry used last instead of adding a third.
  expect(urls(activate(activate(stack, "/"), "/atlas/issues"))).toEqual(["/atlas/issues?issue=19", "/atlas/issues"])
})

test("Home remembers its place and leads back to the view used last", () => {
  const stack = open("/atlas", "/atlas/files", "/atlas/notes", "/atlas/files", "/settings?project=atlas")
  expect([stack.home, stack.current]).toEqual(["/atlas", undefined])
  expect(lastOpen(stack)?.url).toBe("/atlas/files")
  expect(urls(activate(stack, "/personal"))).toEqual(urls(stack))
  expect(restoreOpen(JSON.stringify(stack))).toEqual(stack)
})

test("closing a view leads to the one used before it", () => {
  const stack = close(open("/atlas/a", "/atlas/b", "/atlas/c", "/atlas/a"), "/atlas/a")
  expect(stack.current).toBeUndefined()
  expect(lastOpen(stack)?.url).toBe("/atlas/c")
})

test("corrupt or external entries cannot become stack destinations", () => {
  expect(restoreOpen("broken")).toEqual({ home: "/", views: [] })
  const views = [null, "/", "//example.org", "https://example.org", "/atlas/files"].map((url) => ({ url, used: 1 }))
  expect(restoreOpen(JSON.stringify({ home: "//external", views, current: "/gone" }))).toEqual({
    home: "/",
    views: [{ url: "/atlas/files", used: 1 }],
  })
})
