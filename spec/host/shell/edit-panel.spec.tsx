// Edit Mode's side panel grouping: Overview is the baba (Routes, Handles, Checks, Tests, whatever route is shown), and
// Screen is what is open now (the X-Ray, the inspectors, the handles offered here, Live Facts).
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import type { BabaReport } from "../../../host/shell/src/checks.ts"
import { OverviewInspector, ScreenInspector } from "../../../host/shell/ui/edit/inspector-panel.tsx"
import { TooltipProvider } from "../../../ui/kit/components/tooltip.tsx"

const report: BabaReport = {
  tests: {
    baba: "demo",
    status: "passed",
    ranAt: 0,
    durationMs: 12,
    total: 2,
    passed: 2,
    failed: 0,
    skipped: 0,
    assertions: 3,
    specFiles: ["spec/baba.spec.ts"],
    narrative: "All 2 scenarios verified (3 assertions).",
    suites: [],
  },
  health: [
    { name: "page", label: "Page builds", status: "passed", durationMs: 610 },
    { name: "types", label: "Types check", status: "failed", durationMs: 1700, reason: "src/broken.ts:1: TS2322: no" },
    { name: "border", label: "Imports only babavoss's entries", status: "passed", durationMs: 3 },
    { name: "promptware", label: "Promptware", status: "passed", durationMs: 20 },
  ],
}

/** The text a page shows, without the markers React puts between adjacent texts. */
const text = (html: string) => html.replaceAll("<!-- -->", "")
const titles = (html: string) => [...html.matchAll(/<span class="truncate">([^<]+)<\/span><\/button>/g)].map((m) => m[1])

const overview = (route: string) =>
  renderToString(
    <OverviewInspector
      baba="demo"
      route={route}
      routeMap={[
        { path: "/", kind: "live" },
        { path: "/items/a", kind: "live" },
        { path: "/items/:id", kind: "pattern" },
      ]}
      declared={[
        { name: "tick", description: "Tick once", inputs: {} },
        { name: "rename", inputs: { title: "string", note: { type: "string", optional: true } }, agentOnly: true },
      ]}
      rootHandles={[]}
      report={report}
      loading={false}
      onRun={() => {}}
      onNavigate={() => {}}
    />
  )

describe("edit mode's side panel", () => {
  it("shows the baba in Overview: its routes, every declared handle, its tests and its checks", () => {
    const html = text(overview("/"))

    expect(titles(html)).toEqual(["Routes (3)", "Handles (2)", "Checks (3/4)", "Tests (2/2)"])
    expect(html).toContain("All 2 scenarios verified")
    expect(html).toContain("src/broken.ts:1: TS2322: no")
    expect(html).toContain('data-health="types" data-status="failed"')
    expect(html).toContain("1700ms")
  })

  it("keeps Overview the same whatever route is shown, but for the open route marked", () => {
    const strip = (html: string) => html.replaceAll(' aria-current="page"', "").replace(/class="[^"]*"/g, "")

    expect(strip(overview("/items/a"))).toBe(strip(overview("/")))
    expect(overview("/items/a")).toMatch(/aria-current="page"[^>]*>.*?\/items\/a/)
  })

  it("says where Overview's handles come from when the baba declares none", () => {
    const html = renderToString(
      <OverviewInspector
        baba="demo"
        route="/"
        routeMap={[{ path: "/", kind: "live" }]}
        rootHandles={[{ name: "tick", description: "", open: [] }]}
        loading={false}
        onRun={() => {}}
        onNavigate={() => {}}
      />
    )

    expect(titles(html)).toEqual(["Routes (1)", "Handles offered at / (1)", "Checks", "Tests"])
  })

  it("shows what is open now in Screen: the X-Ray, the handles offered here and the live facts, and no routes", () => {
    const html = renderToString(
      <TooltipProvider>
        <ScreenInspector
        formula="Frame.Split → Content.Prose"
        address="/demo"
        route="/items/a"
        xray={false}
        onToggleXray={() => {}}
        pickMode={false}
        onTogglePick={() => {}}
        onReload={() => {}}
        onRefresh={() => {}}
        layoutNodes={[{ id: "Frame.Split:0", name: "Frame.Split", level: "L1" }]}
        portWidgets={[]}
        targetHandles={[{ name: "rename", description: "", open: ["title"] }]}
        targetFacts={{ title: "A" }}
        onHover={() => {}}
        onToggleHighlight={() => {}}
        onInvokeControl={() => {}}
        />
      </TooltipProvider>
    )

    expect(titles(html)).toEqual(["Handles here (1)", "Live Facts"])
    expect(html).toContain("Frame.Split → Content.Prose")
    expect(text(html)).toContain("/demo/items/a")
    for (const tool of ["Show X-Ray layout outlines", "Pick layout or widget on live baba", "Refresh inspector", "Reload live baba"]) {
      expect(html).toContain(`aria-label="${tool}"`)
    }
  })
})
