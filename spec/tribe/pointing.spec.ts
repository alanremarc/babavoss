// Where the page stands, and what it does when the agent points: it goes there, unless the person is in the middle of something.
import { describe, expect, it } from "bun:test"
import { arrival, placeOf, pointedSince, QUIET_MS, typingIn } from "../../framework/tribe/ui/pointing.ts"

describe("pointing", () => {
  it("reads a place from a path: a tab by its number or its surface's name and the route within it, else home", () => {
    expect(placeOf("/tabs/3/issues/14")).toEqual({ key: "/tabs/3", route: "/issues/14" })
    expect(placeOf("/tabs/3/")).toEqual({ key: "/tabs/3", route: "/" })
    expect(placeOf("/queue/issues/14")).toEqual({ key: "/queue", route: "/issues/14" })
    expect(placeOf("/activity/highlights")).toEqual({ key: "/activity", route: "/highlights" })
    expect(placeOf("/settings")).toEqual({ key: "/settings", route: "/" })
    expect(placeOf("/members")).toEqual({ key: "members", route: "/" })
    expect(placeOf("/members/stall-hunter")).toEqual({ key: "members", route: "/stall-hunter" })
    expect(placeOf("/members/decisions/2/")).toEqual({ key: "members", route: "/decisions/2" })
    expect(placeOf("/")).toEqual({ key: "home", route: "/" })
    expect(placeOf("/tabs")).toEqual({ key: "home", route: "/" })
    expect(placeOf("/Elsewhere")).toEqual({ key: "home", route: "/" })
  })

  it("acts on a pointing once, when its count moves, and not on the page's first look", () => {
    const at = "/tabs/1/issues/2"

    expect(pointedSince(undefined, { at, n: 4 })).toEqual({ seen: 4 })
    expect(pointedSince(undefined, undefined)).toEqual({ seen: 0 })
    expect(pointedSince(4, { at, n: 4 })).toEqual({ seen: 4 })
    expect(pointedSince(4, { at, n: 5 })).toEqual({ seen: 5, fresh: { at, n: 5 } })
    expect(pointedSince(0, { at, n: 1 })).toEqual({ seen: 1, fresh: { at, n: 1 } })
    expect(pointedSince(5, undefined)).toEqual({ seen: 5 })
  })

  it("goes at once to a pointed place, and only offers it while the person types or has just acted", () => {
    const now = 100_000

    expect(arrival({ typing: false, acted: 0 }, now)).toBe("go")
    expect(arrival({ typing: false, acted: now - QUIET_MS }, now)).toBe("go")
    expect(arrival({ typing: false, acted: now - QUIET_MS + 1 }, now)).toBe("offer")
    expect(arrival({ typing: true, acted: 0 }, now)).toBe("offer")
  })

  it("does not treat clicking inside an iframe as typing unless an inner text field has content", () => {
    const bareIframe = { tagName: "IFRAME" } as unknown as Element
    const idleIframe = { tagName: "IFRAME", contentDocument: { activeElement: { tagName: "BODY" } } } as unknown as Element
    const typingIframe = {
      tagName: "IFRAME",
      contentDocument: { activeElement: { tagName: "INPUT", type: "text", value: "draft" } },
    } as unknown as Element
    const emptyInput = { tagName: "INPUT", type: "text", value: "" } as unknown as Element
    const filledInput = { tagName: "INPUT", type: "text", value: "hello" } as unknown as Element

    expect(typingIn(bareIframe)).toBe(false)
    expect(typingIn(idleIframe)).toBe(false)
    expect(typingIn(typingIframe)).toBe(true)
    expect(typingIn(emptyInput)).toBe(false)
    expect(typingIn(filledInput)).toBe(true)
  })
})
