// A refresh's first frame, drawn from the boot island before any client fetch: the rail with every surface, open or not,
// the active tab selected, and its iframe mounted pointing at `/_s/<surface><route>`.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { BOOT_ID } from "../../framework/core/runtime/boot.ts"

const tab = (n: number, surface: string, title: string) => ({ at: `/${surface}`, n, surface, title, close: { kind: "handle", name: "close", args: { n }, open: {} } })
const listed = (name: string) => ({ name, open: { kind: "handle", name: "open", args: { surface: name }, open: {} } })
const served = {
  version: 7,
  views: {
    "/": { title: "baba", surfaces: [listed("canvas"), listed("notes"), listed("queue")], tabs: [tab(1, "notes", "Notes"), tab(2, "queue", "Queue")] },
  },
}

Object.assign(globalThis, {
  location: { pathname: "/queue/issues/40", origin: "http://127.0.0.1:1" },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  document: { getElementById: (id: string) => (id === BOOT_ID ? { textContent: JSON.stringify(served) } : null), querySelector: () => null },
})

const { Shell } = await import("../../framework/tribe/ui/shell.tsx")

describe("a refresh's first frame", () => {
  it("renders the rail on the default side with every surface, dims one not open, and mounts the active tab's iframe", () => {
    const html = renderToString(<Shell />)

    expect(html).toContain('data-rail="right"')
    expect(html.match(/data-rail-id="[^"]+"/g)).toEqual(['data-rail-id="/canvas"', 'data-rail-id="/notes"', 'data-rail-id="/queue"'])
    expect(html).toMatch(/data-rail-id="\/canvas"[^>]*data-unopened="true"/)
    expect(html).toContain('src="/_s/queue/issues/40"')
    expect(html).not.toContain('src="/_s/notes')
    expect(html).not.toContain("onnecting")
  })
})
