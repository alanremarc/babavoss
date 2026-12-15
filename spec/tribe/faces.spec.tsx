// The members' faces as the person glances at them: one for each member at the rail's foot, stacked up from root, whose face
// counts the decisions that wait until each is picked; no two faces in a session share a colour, root included; and an
// exhibit's frame never reaches the session.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { Face, Faces, hues, hueOf } from "../../framework/ui/face.tsx"
import { TooltipProvider } from "../../framework/kit/components/tooltip.tsx"
import { EXHIBIT_CSP, EXHIBIT_SANDBOX, exhibitPage, keptDecisions, titled, waitingOn, waitsLine, type MemberRow, type MembersView } from "../../framework/tribe/ui/pages/members.ts"
import { Letter, MembersPage } from "../../framework/tribe/ui/pages/members.tsx"
import { Rail, type RailMember } from "../../framework/tribe/ui/rail/rail.tsx"

const NOW = 1_800_000_000_000
const row = (name: string, state: MemberRow["state"], on = "", minutes = 0): MemberRow => ({
  at: `/members/${name}`,
  name,
  model: "",
  state,
  on,
  note: "",
  since: minutes ? NOW - minutes * 60_000 : 0,
  unread: 0,
})
const ROOT = row("root", "working")
const brief = (n: number, picked = "") => ({ at: `/members/decisions/${n}`, n, question: `Question ${n}?`, picked })

describe("the rail's foot", () => {
  const members = (view: MembersView): RailMember[] =>
    view.members.map((member) => ({
      name: member.name,
      says: member.name === "root" ? `root · ${waitsLine(waitingOn(view.decisions))}` : member.name,
      ...(member.name === "root" ? { count: waitingOn(view.decisions) } : { state: member.state }),
      open: () => {},
    }))
  const foot = (view: MembersView) =>
    renderToString(
      <TooltipProvider>
        <Rail tabs={[]} active="" select={() => {}} side="right" members={members(view)} onOpenSettings={() => {}} />
      </TooltipProvider>
    )

  it("draws a face for each member, root first in the stack that grows up from the bottom, and the Settings gear below root", () => {
    const html = foot({ members: [ROOT, row("close-reader", "waiting", "root", 4), row("attacker", "working")], decisions: [] })
    const at = (needle: string) => html.indexOf(needle)

    expect(html).toContain("flex-col-reverse")
    expect(at('data-member="root"')).toBeLessThan(at('data-member="close-reader"'))
    expect(at('data-member="close-reader"')).toBeLessThan(at('data-member="attacker"'))
    expect(at('data-member="attacker"')).toBeLessThan(at('data-slot="rail-settings"'))
  })

  it("counts on root's face the decisions that wait on the person until each is picked, and nothing while none waits", () => {
    const waiting = foot({ members: [ROOT], decisions: [brief(1), brief(2, "B")] })
    const none = foot({ members: [ROOT], decisions: [brief(2, "B")] })

    expect(waitingOn([brief(1), brief(2), brief(3, "A")])).toBe(2)
    expect(waiting).toContain('data-count="1"')
    expect(waiting).toContain('aria-label="root · 1 decision waits on you"')
    expect(none).not.toContain("data-count")
  })
})

describe("a member's page", () => {
  const view: MembersView = { members: [ROOT, { ...row("reviewer", "waiting", "root", 5), model: "opus" }], decisions: [brief(1)] }
  const page = (route: string) => renderToString(<MembersPage view={view} route={route} live={false} refuse={() => {}} go={() => {}} />)

  it("shows root's page at /members, and at a decision, saying how many decisions wait", () => {
    expect([waitsLine(1), waitsLine(2)]).toEqual(["1 decision waits on you", "2 decisions wait on you"])
    for (const route of ["/", "/decisions/1", "/nobody"]) {
      expect(page(route)).toContain('data-member="root"')
      expect(page(route)).toContain("1 decision waits on you")
    }
  })

  it("shows a member's own page by its name in the bar every tab has: how it stands, one quiet line while it has no mail, and no decisions", () => {
    const html = page("/reviewer")

    expect(html).toContain('data-member="reviewer"')
    expect(html).toContain('data-baba-layout="Header.Bar"')
    expect(html).toContain(">Reviewer</h1>")
    expect(html).toContain("waiting on Root")
    expect(html).toContain('data-feeds="none"')
    expect(html).not.toContain("data-feed=")
    expect(html).not.toContain('role="radio"')
    expect(html).not.toContain("decision waits")
  })

  it("names each member to the person in Title Case, and keeps the name itself for the address agents type", () => {
    expect(["rail-dragger", "close-reader", "attacker", "root"].map(titled)).toEqual(["Rail Dragger", "Close Reader", "Attacker", "Root"])
    expect(page("/reviewer")).toContain('data-member="reviewer"')
  })

  it("draws a retired member in its feeds without colour, opening no page, and a member still seated as one to open", () => {
    const letter = (retired: boolean) =>
      renderToString(
        <TooltipProvider>
          <Letter message={{ n: 1, from: "close-reader", to: "root", text: "a finding", t: 0 }} other="close-reader" retired={retired} fresh={false} go={() => {}} />
        </TooltipProvider>
      )

    expect(letter(true)).toContain('data-retired="close-reader"')
    expect(letter(true)).toContain("grayscale")
    expect(letter(true)).not.toContain("<button type=\"button\" class=\"font-medium")
    expect(letter(false)).not.toContain("data-retired")
    expect(letter(false)).toContain("hover:underline")
  })
})

describe("faces", () => {
  it("never share a colour in one session, root included, and keep theirs when another joins", () => {
    const names = ["root", ...Array.from({ length: 11 }, (_, i) => `member-${i}`)]
    const twelve = hues(names)
    const thirteen = hues([...names, "late-comer"])

    expect(new Set(twelve.values()).size).toBe(12)
    expect(new Set(thirteen.values()).size).toBe(13)
    expect(hues(names.slice(0, 5))).toEqual(new Map(names.slice(0, 5).map((name) => [name, hues(names).get(name)!])))
  })

  it("are drawn from a name alone, in the session's colour where there is one", () => {
    const palette = new Map([["attacker", 120]])
    const alone = renderToString(<Face name="attacker" size={14} />)
    const placed = renderToString(
      <Faces.Provider value={palette}>
        <Face name="attacker" size={14} />
      </Faces.Provider>
    )

    expect(alone).toContain(`data-hue="${hueOf("attacker")}"`)
    expect(placed).toContain('data-hue="120"')
    expect(alone.replace(/data-hue="[^"]*"|oklch\([^)]*\)/g, "")).toBe(placed.replace(/data-hue="[^"]*"|oklch\([^)]*\)/g, ""))
  })
})

describe("an exhibit's frame", () => {
  it("is never the session's origin, and a drawing runs no script", () => {
    expect(EXHIBIT_SANDBOX).toEqual({ html: "allow-scripts", svg: "" })
    for (const allowed of Object.values(EXHIBIT_SANDBOX)) {
      for (const never of ["allow-same-origin", "allow-forms", "allow-popups", "allow-top-navigation", "allow-modals"]) expect(allowed).not.toContain(never)
    }
  })

  it("is sealed before anything of the exhibit's own: a piece of a page, a drawing and a whole page load nothing from anywhere", () => {
    expect(EXHIBIT_CSP).toContain("default-src 'none'")
    for (const [kind, body] of [
      ["html", "<p>a piece</p>"],
      ["svg", "<svg><image href='http://example.com/a.png'/></svg>"],
      ["html", "<!DOCTYPE html><html><head><script src='http://example.com/a.js'></script></head><body>whole</body></html>"],
    ] as const) {
      const page = exhibitPage(kind, body, true, "--bg:#fff")
      const sealed = page.indexOf(EXHIBIT_CSP)

      expect(sealed).toBeGreaterThan(0)
      expect(sealed).toBeLessThan(page.indexOf("example.com") === -1 ? page.length : page.indexOf("example.com"))
      expect(page.split("<!doctype").length + page.split("<!DOCTYPE").length).toBe(3)
    }
  })
})

describe("the members page while the person looks at it", () => {
  it("keeps a decision root closed in its place, and puts one raised since after those drawn, so nothing moves under the pointer", () => {
    const drawn = ["/members/decisions/3", "/members/decisions/4", "/members/decisions/5"]

    expect(keptDecisions(drawn, ["/members/decisions/4", "/members/decisions/5"])).toEqual(drawn)
    expect(keptDecisions(drawn, ["/members/decisions/4", "/members/decisions/5", "/members/decisions/6"])).toEqual([...drawn, "/members/decisions/6"])
    expect(keptDecisions([], ["/members/decisions/4"])).toEqual(["/members/decisions/4"])
  })
})
