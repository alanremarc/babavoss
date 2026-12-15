// A refresh's first frame, drawn from the boot island before any client fetch: the rail with every open tab in open
// order, the active tab selected, and its iframe mounted pointing at `/_s/<surface><route>`.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { BOOT_ID } from "../../framework/core/runtime/boot.ts"

const tab = (n: number, surface: string, title: string) => ({ at: `/tabs/${n}`, n, surface, title, close: { kind: "handle", name: "close", args: { n }, open: {} } })
const served = {
  version: 7,
  views: {
    "/": { title: "baba", surfaces: [], tabs: [tab(1, "notes", "Notes"), tab(2, "queue", "Queue")] },
  },
}

Object.assign(globalThis, {
  location: { pathname: "/tabs/2/issues/40", origin: "http://127.0.0.1:1" },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  document: { getElementById: (id: string) => (id === BOOT_ID ? { textContent: JSON.stringify(served) } : null), querySelector: () => null },
})

const { Shell } = await import("../../framework/tribe/ui/shell.tsx")

describe("a refresh's first frame", () => {
  it("renders the rail on the default side with open tabs and mounts the active tab's iframe", () => {
    const html = renderToString(<Shell />)

    expect(html).toContain('data-rail="right"')
    expect(html).toContain('data-rail-id="/tabs/1"')
    expect(html).toContain('data-rail-id="/tabs/2"')
    expect(html).toContain('src="/_s/queue/issues/40"')
    expect(html).not.toContain('src="/_s/notes')
    expect(html).not.toContain("onnecting")
  })
})
