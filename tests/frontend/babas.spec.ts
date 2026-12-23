// Unit specs for the home's list of babas: names, order, the last change in words, how long ago, and finding one

import { describe, expect, test } from "bun:test"
import {
  babaAbout,
  babaLabel,
  babaName,
  babaSubject,
  changeSentence,
  filterBabas,
  isOpen,
  listBabas,
  readableAction,
} from "../../frontend/core/babas.ts"
import { timeAgo } from "../../frontend/core/figures.ts"
import type { ApiBabaSummary, BabaChange } from "../../sdk/contracts/index.ts"

const NOW = Date.parse("2026-12-22T12:00:00Z")
const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()

function baba(babaId: string, more: Partial<ApiBabaSummary> = {}): ApiBabaSummary {
  return {
    babaId,
    skill: "review",
    title: "",
    homeDir: "/work/shop",
    status: "asleep",
    gen: 1,
    route: "/",
    url: "",
    studioUrl: "",
    updatedAt: ago(10),
    saved: true,
    avatar: "",
    blueprintAvatar: "",
    ...more,
  }
}

const change = (by: BabaChange["by"], action: string, summary?: string, minutes = 5): BabaChange => ({
  by,
  action,
  at: ago(minutes),
  ...(summary ? { summary } : {}),
})

describe("name", () => {
  test("its name, and until it has one its title or its skill", () => {
    expect(babaName(baba("a", { name: "Login bug", title: "Reviews (3)" }))).toBe("Login bug")
    expect(babaName(baba("a", { title: "Reviews (3)" }))).toBe("Reviews (3)")
    expect(babaName(baba("a"))).toBe("review")
    expect(babaName(baba("a", { name: "  ", title: " " }))).toBe("review")
  })

  test("a title does not repeat its skill in front", () => {
    expect(babaName(baba("a", { title: "Review: login" }))).toBe("login")
    expect(babaName(baba("a", { title: "review:" }))).toBe("review:")
    expect(babaName(baba("a", { title: "Reviewers" }))).toBe("Reviewers")
  })

  test("its subject stands beside the name, unless both say the same", () => {
    expect(babaAbout(baba("a", { name: "Bolu", title: "Review: login" }))).toBe("login")
    expect(babaAbout(baba("a", { name: "Bolu" }))).toBe("review")
    expect(babaSubject(baba("a", { name: "Bolu", title: "Review: login" }))).toBe("login")
    expect(babaSubject(baba("a", { name: "Bolu" }))).toBe("review")
    expect(babaSubject(baba("a", { name: "Film check", title: "Film Check" }))).toBeNull()
    expect(babaSubject(baba("a", { title: "Reviews (3)" }))).toBeNull()
    expect(babaLabel(baba("a", { name: "Bolu", title: "Reviews (3)" }))).toBe("Bolu · Reviews (3)")
    expect(babaLabel(baba("a"))).toBe("review")
  })
})

describe("order", () => {
  test("newest change first, whatever was only touched later", () => {
    const list = listBabas([
      baba("old", { change: change("person", "x", undefined, 90), updatedAt: ago(1) }),
      baba("new", { change: change("agent", "x", undefined, 2), updatedAt: ago(80) }),
      baba("unsaid", { updatedAt: ago(30) }),
    ])
    expect(list.map((b) => b.babaId)).toEqual(["new", "unsaid", "old"])
  })

  test("times written with and without fractions compare as times", () => {
    const list = listBabas([
      baba("a", { updatedAt: "2026-12-22T10:00:00Z" }),
      baba("b", { updatedAt: "2026-12-22T10:00:00.5Z" }),
    ])
    expect(list.map((b) => b.babaId)).toEqual(["b", "a"])
  })

  test("a baba with nothing saved is listed only while it is open or being opened", () => {
    const empty = baba("empty", { saved: false })
    expect(listBabas([empty])).toEqual([])
    expect(listBabas([empty], new Set(["empty"]))).toHaveLength(1)
    expect(listBabas([{ ...empty, status: "awake" }])).toHaveLength(1)
  })

  test("a baba left open sleeps in the bar", () => {
    expect(isOpen(baba("a", { open: true }))).toBe(true)
    expect(isOpen(baba("a"))).toBe(false)
  })
})

describe("change sentence", () => {
  test("a summary that starts with what was done reads as one sentence", () => {
    expect(changeSentence(change("person", "window", "changed the window"))).toBe("You changed the window")
    expect(changeSentence(change("agent", "keep", "Kept piece #4"))).toBe("An agent kept piece #4")
    expect(changeSentence(change("system", "sync", "synced 5 accounts"))).toBe("The baba synced 5 accounts")
  })

  test("any other summary follows a colon, unbent", () => {
    expect(changeSentence(change("agent", "record", "finding #12 recorded"))).toBe("An agent: finding #12 recorded")
    expect(changeSentence(change("system", "poll", "3 open, 1 waits"))).toBe("The baba: 3 open, 1 waits")
    expect(changeSentence(change("person", "add", "seed list is ready"))).toBe("You: seed list is ready")
    expect(changeSentence(change("person", "add", "feed added"))).toBe("You: feed added")
  })

  test("without a summary the action's name is made readable", () => {
    expect(changeSentence(change("person", "selectFile"))).toBe("You: select file")
    expect(changeSentence(change("agent", "set-env", "  "))).toBe("An agent: set env")
    expect(readableAction("record_finding-status")).toBe("record finding status")
  })

  test("line breaks do not reach the row", () => {
    expect(changeSentence(change("agent", "x", "kept a\n  and b"))).toBe("An agent kept a and b")
  })
})

test("how long ago stays short, and turns into a date after a week", () => {
  expect(timeAgo(ago(0.5), NOW)).toBe("now")
  expect(timeAgo(ago(-3), NOW)).toBe("now")
  expect(timeAgo(ago(59), NOW)).toBe("59 min ago")
  expect(timeAgo(ago(60), NOW)).toBe("1 h ago")
  expect(timeAgo(ago(60 * 47), NOW)).toBe("1 d ago")
  expect(timeAgo("2026-12-01T12:00:00Z", NOW)).toBe("Dec 1")
  expect(timeAgo("2025-12-01T12:00:00Z", NOW)).toBe("Dec 1, 2025")
  expect(timeAgo("never", NOW)).toBe("")
})

test("finding a baba needs every word, over its name, skill, id and last change", () => {
  const list = [
    baba("review-1", { name: "Login bug", change: change("agent", "keep", "kept the token note") }),
    baba("imagine-2", { skill: "imagine", name: "Login board" }),
  ]
  const found = (query: string): readonly string[] => filterBabas(list, query).map((b) => b.babaId)
  expect(found(" ")).toEqual(["review-1", "imagine-2"])
  expect(found("LOGIN")).toEqual(["review-1", "imagine-2"])
  expect(found("board login")).toEqual(["imagine-2"])
  expect(found("token")).toEqual(["review-1"])
  expect(found("login nothing")).toEqual([])
})
