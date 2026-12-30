// The mark and the question that an action gets from the consequence of its tool.
import { expect, test } from "bun:test"
import { markOf, questionOf } from "../../hud/core/consequence.ts"

const costs = "ElevenLabs charges by the length of the video."
const destroys = "The old words are lost."

test("an action without a consequence has no mark and asks nothing", () => {
  expect(markOf()).toBe("")
  expect(markOf({})).toBe("")
  expect(questionOf("Play")).toBeUndefined()
  expect(questionOf("Play", undefined, {})).toBeUndefined()
})
test("the most serious kind comes first, whatever the order of the declaration", () => {
  expect(markOf({ costs, destroys })).toBe("for good, costs")
  expect(questionOf("Transcribe", undefined, { costs, destroys })).toEqual({
    title: "Transcribe?",
    detail: destroys + " " + costs,
  })
})
test("the words of the baba replace only what they say", () => {
  expect(questionOf("Transcribe", { detail: "It costs $0.40." }, { costs })).toEqual({
    title: "Transcribe?",
    detail: "It costs $0.40.",
  })
  expect(questionOf("Transcribe", { title: "Transcribe it again?" }, { costs })).toEqual({
    title: "Transcribe it again?",
    detail: costs,
  })
  expect(questionOf("Send", { title: "Send the film?" })).toEqual({ title: "Send the film?", detail: undefined })
})
