// Stories for presence on a tab: whoever made an agent call shows as a face on the tab it landed in; a call that stands alone
// is gone within a second; a second soon after says its actor is at work, and the face then holds while they keep acting
// there, at an agent's pace of a call every few seconds, and fades once they stop; two faces at most, each in its place, and
// a third actor waits for one to stop; the person's own actions and refused calls show none.
import { expect, it } from "bun:test"
import { AT_ONCE, AT_WORK_WITHIN, FADE_OUT, faces, heard, HOLD, HOLD_AT_WORK, nextChange, type Presence } from "../../framework/tribe/ui/shell/presence.ts"

const TAB = "/files"
const ROOT = "agent:s"
const member = (name: string) => `member:${name}`

/** The page as it hears calls over time: each `at` a call at a time in ms, then what the tab shows at a moment. */
const page = () => {
  let presence: Presence = {}

  return {
    at: (t: number, actor: string, tab = TAB, refused?: string) => void (presence = heard(presence, { tab, actor, ...(refused !== undefined && { refused }) }, t)),
    sees: (t: number, tab = TAB) => faces(presence, tab, t).map((it) => `${it.place}:${it.name}${it.fading ? " fading" : ""}`),
    next: (t: number) => nextChange(presence, t),
  }
}

it("one call shows its actor's face on the tab it landed in; root has a face as members do", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(0, member("close-reader"), "/blast")

  expect(p.sees(0)).toEqual(["0:root"])
  expect(p.sees(0, "/blast")).toEqual(["0:close-reader"])
  expect(p.sees(0, "/qa")).toEqual([])
})

it("a call that stands alone shows its face for a moment: it holds, fades, and is gone within a second", () => {
  const p = page()

  p.at(0, ROOT)

  expect(p.sees(HOLD - 1)).toEqual(["0:root"])
  expect(p.next(0)).toBe(HOLD)
  expect(p.sees(HOLD)).toEqual(["0:root fading"])
  expect(p.next(HOLD)).toBe(HOLD + FADE_OUT)
  expect(p.sees(HOLD + FADE_OUT)).toEqual([])
  expect(p.next(HOLD + FADE_OUT)).toBeUndefined()
  expect(HOLD + FADE_OUT).toBeLessThan(1000)
})

it("a second call soon after the first says its actor is at work: the face comes back and holds, longer than an agent takes between two calls", () => {
  const p = page()

  p.at(0, ROOT)

  expect(p.sees(2000)).toEqual([])

  p.at(3000, ROOT)

  expect(p.sees(3000 + HOLD_AT_WORK - 1)).toEqual(["0:root"])
  expect(p.sees(3000 + HOLD_AT_WORK)).toEqual(["0:root fading"])
  expect(p.sees(3000 + HOLD_AT_WORK + FADE_OUT)).toEqual([])
})

it("a call long after the last stands alone again", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(3000, ROOT)
  p.at(3000 + AT_WORK_WITHIN, ROOT)

  expect(p.sees(3000 + AT_WORK_WITHIN + HOLD)).toEqual(["0:root fading"])
})

it("an actor calling steadily shows one still face for as long as it acts: each call only extends the hold, never a new face", () => {
  const p = page()

  for (let t = 0; t <= 5000; t += 400) {
    p.at(t, member("stall-hunter"))
    expect(p.sees(t + 399)).toEqual(["0:stall-hunter"])
  }

  expect(p.sees(4800 + HOLD_AT_WORK)).toEqual(["0:stall-hunter fading"])
})

it("a member at an agent's pace, a call every few seconds, shows one still face from its second call to its last, never one that goes and comes", () => {
  const p = page()
  const calls = [500, 3000, 6000, 7500, 11500]

  // What the page draws at every quarter second, each call heard in its turn: the first call's face is gone within a second.
  for (let t = 500; t <= 12000; t += 250) {
    for (const call of calls) if (call > t - 250 && call <= t) p.at(call, member("stall-hunter"))
    if (t >= 3000) expect(p.sees(t)).toEqual(["0:stall-hunter"])
    else if (t >= 500 + HOLD + FADE_OUT) expect(p.sees(t)).toEqual([])
  }

  expect(p.sees(11500 + HOLD_AT_WORK)).toEqual(["0:stall-hunter fading"])
})

it("a call while the face fades brings it back where it is, so it never goes and comes again", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(HOLD + 100, ROOT)

  expect(p.sees(HOLD + 100)).toEqual(["0:root"])
  expect(p.sees(2 * HOLD + 99)).toEqual(["0:root"])
})

it("a tab shows two faces at most: a third actor puts out neither while both hold, so three at work never change the pair", () => {
  const p = page()

  expect(AT_ONCE).toBe(2)
  p.at(0, ROOT)
  p.at(100, member("attacker"))

  expect(p.sees(100)).toEqual(["0:root", "1:attacker"])

  for (let t = 200; t <= 3 * HOLD_AT_WORK; t += 600) {
    p.at(t, ROOT)
    p.at(t + 200, member("attacker"))
    p.at(t + 400, member("maintainer"))
    expect(p.sees(t + 400)).toEqual(["0:root", "1:attacker"])
  }
})

it("a third actor takes the place of a face that has stopped and fades, and the other does not move", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(100, member("attacker"))
  p.at(HOLD, ROOT)

  // The attacker was last heard at 100 and fades from HOLD + 100; root still holds.
  p.at(HOLD + 200, member("maintainer"))

  expect(p.sees(HOLD + 200)).toEqual(["0:root", "1:maintainer"])
})

it("a face left alone keeps its place when the one before it is gone", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(500, member("attacker"))

  expect(p.sees(HOLD + FADE_OUT)).toEqual(["1:attacker"])

  p.at(HOLD + FADE_OUT, member("maintainer"))

  expect(p.sees(HOLD + FADE_OUT)).toEqual(["1:attacker", "0:maintainer"])
})

it("an actor at work whose face is gone comes back in a free place, and puts out no face that holds", () => {
  const p = page()

  p.at(0, ROOT)
  p.at(2000, member("attacker"))
  p.at(2100, member("attacker"))
  p.at(2200, member("maintainer"))
  p.at(2300, member("maintainer"))

  // Root's face is long gone, and both places are held: root's next call shows nothing, though root is at work.
  p.at(3000, ROOT)

  expect(p.sees(3000)).toEqual(["0:attacker", "1:maintainer"])

  // The attacker stopped at 2100 and fades from then plus the hold: root takes its place and holds, as one at work.
  p.at(2100 + HOLD_AT_WORK, ROOT)

  expect(p.sees(2100 + HOLD_AT_WORK)).toEqual(["1:maintainer", "0:root"])
  expect(p.sees(2100 + 2 * HOLD_AT_WORK - 1)).toEqual(["0:root"])
})

it("a refused call and the person's own action show no face, and extend none", () => {
  const p = page()

  p.at(0, "person")
  p.at(0, member("attacker"), TAB, "root enlists members")

  expect(p.sees(0)).toEqual([])

  p.at(0, ROOT)
  p.at(500, ROOT, TAB, "no such action")
  p.at(500, "person")

  expect(p.sees(HOLD)).toEqual(["0:root fading"])
})
