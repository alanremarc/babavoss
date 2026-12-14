// The logo button and its popover, as the person glances at them: each row says a member's name, how it stands and since
// when; with root alone the popover says so in a line; the logo counts the decisions that wait until each is picked; and
// no two faces in a session share a colour, root included.
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import { Face, Faces } from "../../framework/tribe/ui/face.tsx"
import { EXHIBIT_CSP, EXHIBIT_SANDBOX, exhibitPage, hues, keptDecisions, hueOf, NO_MEMBERS, standing, waitingOn, type MemberRow, type MembersView } from "../../framework/tribe/ui/members.ts"
import { MembersButton, Roster } from "../../framework/tribe/ui/members.tsx"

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
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").split("|").map((part) => part.trim()).filter(Boolean)

describe("the popover", () => {
  it("says each member's name, how it stands and since when, root first", () => {
    const view: MembersView = { members: [ROOT, row("close-reader", "waiting", "root", 4), row("attacker", "working", "", 72), row("maintainer", "done", "", 0)], decisions: [] }
    const html = renderToString(<Roster view={view} now={NOW} go={() => {}} />)

    expect(text(html)).toEqual(["root", "working", "close-reader", "waiting on root · 4m", "attacker", "working · 1h 12m", "maintainer", "done"])
    expect(standing(row("x", "stopped", "", 0.5), NOW)).toBe("stopped · just now")
    expect(html).not.toContain('data-row="decisions"')
  })

  it("says only that there are no members while root works alone", () => {
    const html = renderToString(<Roster view={{ members: [ROOT], decisions: [] }} now={NOW} go={() => {}} />)

    expect(text(html)).toEqual([NO_MEMBERS])
    expect(NO_MEMBERS).toBe("No members yet.")
  })

  it("leads with a row for the decisions that wait, which opens the members page", () => {
    const html = renderToString(<Roster view={{ members: [ROOT], decisions: [brief(1), brief(2), brief(3, "Option A")] }} now={NOW} go={() => {}} />)

    expect(text(html)).toEqual(["2", "2 decisions wait on you", NO_MEMBERS])
  })
})

describe("the logo", () => {
  it("counts the decisions that wait on the person until each is picked, and nothing while none waits", () => {
    const waiting = renderToString(<MembersButton view={{ members: [ROOT], decisions: [brief(1), brief(2, "B")] }} active={false} go={() => {}} />)
    const none = renderToString(<MembersButton view={{ members: [ROOT], decisions: [brief(2, "B")] }} active={false} go={() => {}} />)

    expect(waitingOn([brief(1), brief(2), brief(3, "A")])).toBe(2)
    expect(waiting).toContain('data-count="1"')
    expect(waiting).toContain('aria-label="Members. 1 decision waits on you"')
    expect(none).not.toContain("data-count")
    expect(none).toContain('aria-label="Members"')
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
