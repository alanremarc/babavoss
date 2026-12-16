// Stories of the review baba: a change read from a base, findings recorded by perspective, signatures bound to a tree,
// and a score that is arithmetic over the records alone. Each of the brief's invariants is a story here.
import { describe, expect, test } from "bun:test"
import { story } from "babavoss/core"
import { FRAMINGS, reviewOf } from "../src/records.ts"
import { ruleOf } from "../src/score.ts"
import { createReview } from "../src/baba.ts"
import { FILES, memory } from "./memory.ts"

type Seen = Record<string, unknown> & { perspectives: { name: string; score: number | null; signed: boolean; stale: boolean; sum: string }[] }

const opened = async (world = memory()) => {
  const told = story(createReview(world.io), { effects: "real" })

  await told.world.idle()

  return { ...told, ...world }
}

const FOUR = ["security", "cleanliness", "testing", "lean"]

const at = (p: string) => `/1/perspectives/${p}`
/** What a perspective's reviewer passes on every find, close and sign: the perspective it speaks as. */
const as = (p: string) => ({ n: 1, perspective: p })

/** A review of the change from main, read. */
const started = async (world = memory()) => {
  const it = await opened(world)

  expect(await it.agent.call("/", "review", { base: "main" })).toMatchObject({ outcome: "written" })
  await it.world.idle()

  return it
}
const blocker = { file: "src/login.ts", line: 12, severity: "blocker", text: "The token is compared with ==.", breaks: "a token of the wrong type compares equal" }
const signAll = async (it: Awaited<ReturnType<typeof started>>) => {
  for (const p of ["security", "cleanliness", "testing", "lean"]) expect(await it.agent.call(at(p), "sign", { ...as(p), note: "read whole" })).toMatchObject({ outcome: "written" })
}

describe("a review", () => {
  test("starts from a base, reads the working tree, and stands incomplete with four perspectives unsigned", async () => {
    const it = await started()

    expect(it.agent.sees("/")).toMatchObject({ reviews: [{ n: 1, base: "main", standing: "incomplete", score: null, signed: "0 of 4 signed" }] })
    expect(it.agent.sees("/1")).toMatchObject({
      score: null,
      complete: false,
      base_tree: "b0",
      head_tree: "t1",
      moved: false,
      perspectives: [{ name: "security", score: null, signed: false }, { name: "cleanliness" }, { name: "testing" }, { name: "lean" }],
    })
    expect(it.agent.sees(at("testing"))).toMatchObject({ framing: expect.stringContaining("A finding names"), diff: "git diff b0 t1", files: [{ path: "src/login.ts", lines: 40 }, {}, {}] })
    expect(it.agent.offered(at("testing"))).toEqual(["find", "close", "sign"])
    // A reviewer's handles are the agent's: the page has no control for them, and the person is not offered them.
    expect(it.person.offered(at("testing"))).toEqual([])
  })

  test("a base git does not know starts nothing, and says why", async () => {
    const it = await opened()

    await it.agent.call("/", "review", { base: "nowhere" })
    await it.world.idle()
    expect(it.agent.noticed()).toEqual([expect.stringContaining('review 1 was not started: git knows no base "nowhere"')])
    expect(it.agent.sees("/")).toMatchObject({ reviews: [] })
  })

  test("outside a git repository a review is refused", async () => {
    const world = memory()

    world.edit(undefined)

    const it = await opened(world)

    expect(await it.agent.call("/", "review", { base: "main" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not in a git repository") })
  })

  test("the same base again reads its review afresh instead of starting another", async () => {
    const it = await started()

    it.edit("t2")
    await it.agent.call("/", "review", { base: "main" })
    await it.world.idle()
    expect(it.agent.sees("/")).toMatchObject({ reviews: [{ n: 1 }] })
    expect(it.agent.sees("/1")).toMatchObject({ head_tree: "t2", moved: false, said: "where HEAD left main" })
  })
})

describe("findings", () => {
  test("a blocker or a should without breaks is refused; a note may go without", async () => {
    const it = await started()
    const { breaks: _, ...bare } = blocker

    expect(await it.agent.call(at("security"), "find", { ...as("security"), ...bare })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("names in breaks") })
    expect(await it.agent.call(at("security"), "find", { ...as("security"), ...bare, severity: "should", breaks: "  " })).toMatchObject({ outcome: "refused" })
    expect(await it.agent.call(at("security"), "find", { ...as("security"), ...bare, severity: "note" })).toMatchObject({ outcome: "written" })
    expect(await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })).toMatchObject({ outcome: "written" })
  })

  test("are refused for a perspective the review lacks and a file the change does not touch; the change as a whole is legal", async () => {
    const it = await started()

    expect(await it.agent.call("/1/perspectives/style", "find", { ...as("style"), ...blocker })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("no perspective style") })
    expect(await it.agent.call(at("lean"), "find", { ...as("security"), ...blocker })).toMatchObject({ outcome: "refused" })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, file: "src/other.ts" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("not in this change") })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, line: 41 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("has 40 lines") })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, file: "src/old.ts", line: 3 })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("deleted") })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, file: "", line: 4 })).toMatchObject({ outcome: "refused" })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, file: "", line: 0 })).toMatchObject({ outcome: "written" })
    expect(await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, file: "src/old.ts", line: 0 })).toMatchObject({ outcome: "written" })
  })

  test("several arriving together all land, each with its own number", async () => {
    const it = await started()
    const answers = await Promise.all(
      ["security", "testing", "security", "lean", "testing", "cleanliness"].map((p, i) =>
        it.agent.call(at(p), "find", { ...as(p), file: "src/login.ts", line: i + 1, severity: "note", text: `note ${i}` }),
      ),
    )

    expect(answers.every((a) => a.outcome === "written")).toBe(true)
    await it.world.idle()

    const { findings } = it.agent.sees("/1") as { findings: { k: number; text: string }[] }

    expect(findings.map((f) => f.k)).toEqual([1, 2, 3, 4, 5, 6])
    expect(new Set(findings.map((f) => f.text)).size).toBe(6)
    expect(it.kept(1)?.findings).toHaveLength(6)
  })

  test("a finding is pinned to the tree it was read on and quotes the lines around it", async () => {
    const it = await started()

    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    await it.world.idle()
    expect(it.person.sees("/1/findings/1")).toMatchObject({ where: "src/login.ts:12", breaks: blocker.breaks, tree: "t1", current: true, weight: 40, quote: { from: 10 } })
  })

  test("cannot be pinned once the working tree moved from the head: the line says to read again", async () => {
    const it = await started()

    it.edit("t2")
    await it.world.idle()
    expect(await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("read n=1 again") })
  })
})

describe("signatures and the score", () => {
  test("sign is refused once the working tree is no longer the head the review last read", async () => {
    const it = await started()

    it.edit("t2")
    await it.world.idle()
    expect(await it.agent.call(at("security"), "sign", { ...as("security"), note: "read" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("read n=1 again") })
    await it.agent.call("/1", "read", { n: 1 })
    await it.world.idle()
    expect(await it.agent.call(at("security"), "sign", { ...as("security"), note: "read" })).toMatchObject({ outcome: "written" })
  })

  test("closing a finding of another perspective is refused; its own perspective closes it, on the tree as it is", async () => {
    const it = await started()

    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    expect(await it.agent.call(at("lean"), "close", { ...as("lean"), k: 1, note: "looks fine" })).toMatchObject({
      outcome: "refused",
      reason: expect.stringContaining("finding 1 is security's, not lean's"),
    })
    it.edit("t2")
    await it.world.idle()
    expect(await it.agent.call(at("security"), "close", { ...as("security"), k: 1, note: "=== on t2" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("read n=1 again") })
    await it.agent.call("/1", "read", { n: 1 })
    await it.world.idle()
    expect(await it.agent.call(at("security"), "close", { ...as("security"), k: 1, note: "=== on t2" })).toMatchObject({ outcome: "written" })
    expect(await it.agent.call("/1", "mark", { n: 1, k: 1, state: "open", note: "no" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("closing is final") })
    expect(it.agent.offered("/1/findings/1")).toEqual([])
  })

  test("fixed and disputed move no score; closed does", async () => {
    const it = await started()
    const score = () => (it.person.sees("/1") as Seen).perspectives.find((p) => p.name === "security")!

    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker, severity: "should", line: 3 })
    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker, severity: "note", line: 4 })
    await it.agent.call(at("security"), "sign", { ...as("security"), note: "read whole" })
    expect(score()).toMatchObject({ score: 48, sum: "100 − 1×40 − 1×10 − 1×2 = 48" })
    await it.agent.call("/1", "mark", { n: 1, k: 1, state: "fixed", note: "uses ===, commit abc" })
    await it.agent.call("/1", "mark", { n: 1, k: 2, state: "disputed", note: "the caller checks it" })
    expect(score()).toMatchObject({ score: 48 })
    await it.agent.call(at("security"), "close", { ...as("security"), k: 1, note: "verified on t1" })
    expect(score()).toMatchObject({ score: 88, sum: "100 − 1×10 − 1×2 = 88" })
  })

  test("a perspective scores 0 at the floor, and the review scores its lowest once every perspective has signed", async () => {
    const it = await started()

    for (const line of [1, 2, 3]) await it.agent.call(at("testing"), "find", { ...as("testing"), ...blocker, line })
    await it.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, severity: "should" })
    await it.agent.call(at("security"), "sign", { ...as("security"), note: "read" })
    expect(it.agent.sees("/")).toMatchObject({ reviews: [{ score: null, standing: "incomplete", signed: "1 of 4 signed" }] })
    await signAll(it)
    expect(it.agent.sees("/1")).toMatchObject({ score: 0, complete: true, perspectives: [{ score: 100 }, { score: 100 }, { score: 0, sum: "100 − 3×40 = -20 → 0" }, { score: 90 }] })
  })

  test("an edit after signing turns every signature stale and the review incomplete, with no call from anyone", async () => {
    const it = await started()

    await signAll(it)
    expect(it.agent.sees("/1")).toMatchObject({ score: 100, complete: true })
    it.agent.told()
    it.edit("t2")
    await it.world.idle()
    expect(it.agent.sees("/1")).toMatchObject({ score: null, complete: false, moved: true, stale: ["security", "cleanliness", "testing", "lean"] })
    expect(it.agent.sees("/")).toMatchObject({ reviews: [{ standing: "incomplete", signed: "4 of 4 signed, 4 stale" }] })
    expect(it.agent.told().join("\n")).toContain("incomplete")
    // Reading the new tree leaves them stale: a signature binds the tree it was given on.
    await it.agent.call("/1", "read", { n: 1 })
    await it.world.idle()
    expect(it.agent.sees("/1")).toMatchObject({ moved: false, complete: false, stale: ["security", "cleanliness", "testing", "lean"] })
  })

  test("the same records give the same numbers in a fresh baba: reviews outlive the session", async () => {
    const world = memory()
    const first = await started(world)

    await first.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    await first.agent.call("/1", "account", { n: 1, text: "Login hardened. Not proved: the expiry path." })
    await signAll(first)
    await first.world.idle()

    const fresh = await opened(world)

    expect(fresh.person.sees("/1")).toEqual(first.person.sees("/1"))
    expect(fresh.person.sees("/1")).toMatchObject({ score: 60, complete: true, account_text: "Login hardened. Not proved: the expiry path." })
  })

  test("another session's writes are heard", async () => {
    const world = memory()
    const one = await started(world)
    const two = await opened(world)

    await one.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, severity: "note" })
    await one.world.idle()
    await two.world.idle()
    expect(two.person.sees("/1")).toMatchObject({ findings: [{ k: 1, perspective: "lean" }] })
    // The second session's own finding takes the next number, and the first hears it too.
    await two.agent.call(at("lean"), "find", { ...as("lean"), ...blocker, severity: "note", line: 2 })
    await two.world.idle()
    await one.world.idle()
    expect(one.person.sees("/1")).toMatchObject({ findings: [{ k: 1 }, { k: 2 }] })
  })
})

describe("perspectives", () => {
  test("another may be added; one that has spoken can be neither rewritten nor dropped", async () => {
    const it = await started()
    const framing = "Takes the change as a public API. A finding names the caller it breaks."

    expect(await it.agent.call("/1", "perspective", { n: 1, name: "api", framing })).toMatchObject({ outcome: "written" })
    expect(await it.agent.call("/1", "perspective", { n: 1, name: "API!", framing })).toMatchObject({ outcome: "refused" })
    expect(it.agent.sees("/1")).toMatchObject({ unsigned: ["security", "cleanliness", "testing", "lean", "api"] })
    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    expect(await it.agent.call("/1", "drop_perspective", { n: 1, name: "security" })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("has spoken") })
    expect(await it.agent.call("/1", "perspective", { n: 1, name: "security", framing })).toMatchObject({ outcome: "refused", reason: expect.stringContaining("has spoken") })
    expect(await it.agent.call("/1", "drop_perspective", { n: 1, name: "lean" })).toMatchObject({ outcome: "written" })
    expect((it.agent.sees("/1") as Seen).perspectives.map((p) => p.name)).toEqual(["security", "cleanliness", "testing", "api"])
  })

  test("with every perspective dropped, the review is no number", async () => {
    const it = await started()

    for (const name of ["security", "cleanliness", "testing", "lean"]) await it.agent.call("/1", "drop_perspective", { n: 1, name })
    expect(it.agent.sees("/")).toMatchObject({ reviews: [{ score: null, standing: "incomplete", signed: "no perspectives" }] })
  })
})

describe("records", () => {
  test("a record written with seats loads, its seat fields dropped and all else as it was", () => {
    const sig = { head: "t1", note: "read", by: "agent", t: 1 }
    const seated = { seat: { hash: "ab".repeat(32), t: 1 }, seats: [{ act: "claimed", by: "agent", t: 1 }] }
    const record = {
      n: 1,
      v: 3,
      dir: "/repo",
      base: "main",
      baseTree: "b0",
      said: "where HEAD left main",
      head: "t1",
      read: 1,
      files: FILES,
      t: 1,
      perspectives: FRAMINGS.map((p, i) => ({ ...p, ...seated, ...(i === 0 && { signature: sig }) })),
      findings: [],
    }

    expect(reviewOf(JSON.parse(JSON.stringify(record)))).toEqual({ ...record, perspectives: FRAMINGS.map((p, i) => ({ ...p, ...(i === 0 && { signature: sig }) })) })
  })
})

describe("the arithmetic's words", () => {
  test("the rule states the weights the sums use, whatever they are", async () => {
    const it = await started()
    const { arithmetic } = it.person.sees("/1") as { arithmetic: { weights: Record<string, number>; rule: string } }

    for (const [s, w] of Object.entries(arithmetic.weights)) expect(arithmetic.rule).toContain(`${s} ${w}`)
    expect(ruleOf({ blocker: 7, should: 3, note: 1 })).toContain("(blocker 7, should 3, note 1)")
  })

  test("every path the baba hands out sits under at, so it reaches the reader with the baba's prefix", async () => {
    const it = await started()

    await it.agent.call(at("security"), "find", { ...as("security"), ...blocker })
    expect(it.person.sees("/1/findings/1")).toMatchObject({ at: "/1/findings/1", perspective_page: { at: "/1/perspectives/security" } })

    const loose: string[] = []
    const walk = (v: unknown, key = ""): void => {
      if (typeof v === "string" && /^\/\d+(\/|$)/.test(v) && key !== "at") loose.push(`${key}: ${v}`)
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k)
    }

    for (const r of ["/", "/1", "/1/findings/1", ...FOUR.map(at)]) walk(it.person.sees(r))
    expect(loose).toEqual([])
  })
})
