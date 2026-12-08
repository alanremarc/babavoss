// A refresh's first frame, drawn from the island the page was served with before anything is read: the horizontal rail
// with every tab in open order + Home, the active tab selected, floor ownership on the Eyes mark and tab badge, and the
// active tab's page drawn with its seeded views.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { BOOT_ID } from "../../framework/core/runtime/boot.ts"
import { MIDDLE, SPHERE } from "../../framework/shell/ui/gaze.ts"

const tab = (n: number, surface: string, title: string) => ({ at: `/tabs/${n}`, n, surface, title, close: { kind: "handle", name: "close", args: { n }, open: {} } })
const served = {
  version: 7,
  owners: { "/tabs/2": { owner: "agent", since: 1, edits: 2 } },
  views: {
    "/": { title: "baba", surfaces: [], tabs: [tab(1, "notes", "Notes"), tab(2, "queue", "Queue")] },
    "/tabs/2": { issues: [{ n: 40, at: "/tabs/2/issues/40", title: "Refresh" }] },
    "/tabs/2/issues/40": { n: 40, title: "Refresh", about: "the shell whole in the first frame" },
  },
}

Object.assign(globalThis, {
  location: { pathname: "/tabs/2/issues/40", origin: "http://127.0.0.1:1" },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  document: { getElementById: (id: string) => (id === BOOT_ID ? { textContent: JSON.stringify(served) } : null), querySelector: () => null },
})

const { useLive } = await import("../../framework/shell/ui/tab.tsx")
const { Shell } = await import("../../framework/shell/ui/shell.tsx")

function Queue() {
  const { view: root } = useLive<{ issues: { n: number; title: string }[] }>("/")
  const { view: issue } = useLive<{ about: string }>("/issues/40")

  return (
    <p data-page>
      {root?.issues.length ? `${root.issues.length} issues` : "No issues"}: {issue?.about}
    </p>
  )
}
const Notes = () => <p data-page>notes</p>

describe("a refresh's first frame", () => {
  it("is the shell whole on the tab at the address, with that tab's page drawn from what the page was served", () => {
    const html = renderToString(<Shell surfaces={{ queue: { default: Queue }, notes: { default: Notes } }} />)
    const tabs = [...html.matchAll(/role="tab"[^>]*aria-selected="(true|false)"[^>]*aria-label="([^"]*)"/g)].map(([, selected, label]) => `${selected === "true" ? "*" : ""}${label}`)

    expect(html).toContain('data-rail="top"')
    expect(tabs).toEqual(["Notes", "*Queue. Agent is editing", "Home"])
    expect(html).toContain('data-turn="working"')
    expect(html).toContain('data-owner="agent"')
    const edge = MIDDLE - SPHERE.radius
    const diameter = 2 * SPHERE.radius

    expect(html).toContain(`viewBox="${edge} ${edge} ${diameter} ${diameter}"`)
    expect(html).toContain("1 issues<!-- -->: <!-- -->the shell whole in the first frame")
    expect(html).not.toContain("No issues")
    expect(html).not.toContain("onnecting")
    // A tab not yet shown reads and draws nothing.
    expect(html).not.toContain(">notes<")
  })
})
