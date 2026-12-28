// Named views and headless observations use the same domain filters as the four browser applications.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

type Observation = (frame: Record<string, string>, source: unknown) => { title: string; attention: { url: string }[] }

function observer(baba: string): Observation {
  const script = readFileSync(resolve(import.meta.dir, "../../examples/repository/babas", baba, "baba.js"), "utf8")
  return Function(script + "\nreturn observe")()
}

test("a commit view observes its author and date independently of issue state", () => {
  const observe = observer("github")
  const commit = {
    sha: "abc",
    author: { login: "Ari" },
    commit: { committer: { date: "2026-01-02T03:04:00Z" }, message: "Library" },
  }
  const frame = { tab: "commits", author: "Ari", day: "2026-01-02", q: "lib" }
  expect(observe(frame, [commit]).title).toContain("abc")
  expect(observe({ ...frame, author: "Sam" }, [commit]).title).toStartWith("0 ")
  expect(() => observe({ ...frame, commit: "missing" }, [commit])).toThrow()
})

test("an issue label narrows the reported issues and only open issues need attention", () => {
  const observe = observer("github")
  const item = { number: 4, title: "Review", state: "open", labels: [{ name: "design" }] }
  const issues = [item, { ...item, number: 8, state: "closed" }, { ...item, number: 11, labels: [] }]
  const all = observe({ state: "all", label: "design" }, issues)
  expect(all.title).toStartWith("2 ")
  expect(all.attention.map((entry) => entry.url)).toEqual(["/b/project/repository/github?issue=4"])
})

test("a commit can lead to any workflow and missing pinned runs stay unresolved", () => {
  const observe = observer("deployment")
  const source = {
    workflow_runs: [
      {
        path: ".github/workflows/site.yml",
        name: "Site",
        id: 12,
        head_sha: "abc",
        run_number: 3,
        conclusion: "failure",
        head_branch: "main",
      },
    ],
  }
  expect(observe({ commit: "abc", q: "main" }, source).attention[0]?.url).toBe(
    "/b/project/repository/deployment?stage=site&run=12"
  )
  expect(observe({ stage: "release", commit: "abc" }, source).attention).toHaveLength(0)
  expect(() => observe({ stage: "site", run: "11" }, source)).toThrow()
})
