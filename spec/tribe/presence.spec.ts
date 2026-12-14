// Stories for presence on a tab: whoever made an agent call shows as a face on the tab it landed in; the face holds while
// they keep acting there, at an agent's pace of a call every few seconds, and fades once they stop; a call inside the hold
// only extends it; two faces at most, each in its place, and a third actor waits for one to stop; the person's own actions
// and refused calls show none.
import { expect, it } from "bun:test"
import { AT_ONCE, FADE_OUT, faces, heard, HOLD, nextChange, type Presence } from "../../framework/tribe/ui/presence.ts"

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

it("the face holds for the hold after the last call, then fades, then is gone", () => {
  const p = page()

  p.at(0, ROOT)

  expect(p.sees(HOLD - 1)).toEqual(["0:root"])
  expect(p.next(0)).toBe(HOLD)
  expect(p.sees(HOLD)).toEqual(["0:root fading"])
  expect(p.next(HOLD)).toBe(HOLD + FADE_OUT)
  expect(p.sees(HOLD + FADE_OUT)).toEqual([])
  expect(p.next(HOLD + FADE_OUT)).toBeUndefined()
})

it("an actor calling steadily shows one still face for as long as it acts: each call only extends the hold, never a new face", () => {
  const p = page()

  for (let t = 0; t <= 5000; t += 400) {
    p.at(t, member("stall-hunter"))
    expect(p.sees(t + 399)).toEqual(["0:stall-hunter"])
  }

  expect(p.sees(4800 + HOLD)).toEqual(["0:stall-hunter fading"])
})

it("a member at an agent's pace, a call every few seconds, shows one still face throughout, never one that goes and comes", () => {
  const p = page()
  const calls = [500, 3000, 6000, 7500, 11500]

  // What the page draws at every quarter second, each call heard in its turn.
  for (let t = 500; t <= 12000; t += 250) {
    for (const call of calls) if (call > t - 250 && call <= t) p.at(call, member("stall-hunter"))
    expect(p.sees(t)).toEqual(["0:stall-hunter"])
  }

  expect(p.sees(11500 + HOLD)).toEqual(["0:stall-hunter fading"])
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

  for (let t = 200; t <= 3 * HOLD; t += 600) {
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
