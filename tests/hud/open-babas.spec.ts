// The open list records URL identity independently of mounted documents.
import { expect, test } from "bun:test"
import { activate, restoreOpen } from "../../hud/core/open-babas.ts"

test("each checkout remembers one URL and Home preserves the previous baba", () => {
  const stack = [
    "/atlas",
    "/atlas/files?a=1",
    "/atlas@work/files",
    "/atlas/files?a=2",
    "/settings?project=atlas",
  ].reduce(activate, restoreOpen(null))
  expect(stack).toEqual({ home: "/atlas", urls: ["/atlas@work/files", "/atlas/files?a=2"] })
  expect(restoreOpen(JSON.stringify(stack))).toEqual(stack)
  expect(activate(stack, "/personal").urls).toEqual(stack.urls)
})

test("corrupt or external entries cannot become stack destinations", () => {
  expect(restoreOpen("broken")).toEqual({ home: "/", urls: [] })
  expect(
    restoreOpen(
      JSON.stringify({ home: "//external", urls: [null, "/", "//example.org", "https://example.org", "/atlas/files"] })
    )
  ).toEqual({ home: "/", urls: ["/atlas/files"] })
})
