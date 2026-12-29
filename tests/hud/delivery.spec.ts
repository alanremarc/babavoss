// Repository pulse joins revisions and runs without dropping either side.
import { expect, test } from "bun:test"
import { changes, delivery, verdict } from "../../examples/repository/babas/github/delivery.ts"

const run = (id: number, workflow: string, head_sha: string, conclusion: string, hour: number) => ({
  id,
  run_number: id,
  name: workflow,
  path: ".github/workflows/" + workflow + ".yml",
  display_title: "Run " + id,
  head_sha,
  head_branch: "main",
  event: "push",
  created_at: "2026-01-02T0" + hour + ":00:00Z",
  status: conclusion ? "completed" : "in_progress",
  conclusion,
})
const commit = {
  sha: "abc",
  author: { login: "Ari" },
  commit: { author: { name: "Ari" }, committer: { date: "2026-01-02T01:00:00Z" }, message: "Publish\n\nWhy it matters" },
}
const runs = [run(1, "site", "abc", "failure", 2), run(2, "ci", "abc", "success", 2), run(3, "ci", "def", "", 4)]

test("a run outside the commit sample keeps its own revision", () => {
  const list = changes([commit], runs)
  expect(list.map((c) => [c.sha, c.title, c.runs.length])).toEqual([
    ["def", "Run 3", 1],
    ["abc", "Publish", 2],
  ])
  expect(list[1]).toMatchObject({ body: "Why it matters", author: "Ari" })
})

test("a failure decides the verdict until a later attempt of the same workflow passes", () => {
  expect(verdict([runs[0]!, runs[1]!])).toBe("failure")
  expect(verdict([run(4, "site", "abc", "success", 5), runs[0]!, runs[1]!])).toBe("success")
  expect(verdict([])).toBe("")
})

test("each workflow reports its latest run and the last one that passed", () => {
  const [checks, release, pages] = delivery(runs)
  expect([checks?.run?.id, checks?.passed?.id]).toEqual([3, 2])
  expect(release?.run).toBeUndefined()
  expect([pages?.run?.id, pages?.passed]).toEqual([1, undefined])
})
