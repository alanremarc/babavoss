// Named views and headless observations use the same domain filters as the browser applications.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

type Observation = (frame: Record<string, string>, source: unknown) => { title: string; attention: { url: string }[] }

function observer(baba: string): Observation {
  const script = readFileSync(resolve(import.meta.dir, "../../examples/repository/babas", baba, "baba.js"), "utf8")
  return Function(script + "\nreturn observe")()
}

test("an issue label narrows the reported issues and only open issues need attention", () => {
  const observe = observer("github")
  const item = { number: 4, title: "Review", state: "open", labels: [{ name: "design" }] }
  const issues = [item, { ...item, number: 8, state: "closed" }, { ...item, number: 11, labels: [] }]
  const all = observe({ state: "all", label: "design" }, issues)
  expect(all.title).toStartWith("2 ")
  expect(all.attention.map((entry) => entry.url)).toEqual(["./github?issue=4"])
  expect(observe({ issue: "8" }, issues)).toEqual({ title: "#8 closed", attention: [] })
  expect(() => observe({ issue: "12" }, issues)).toThrow()
})

test("the latest run of each workflow decides whether delivery needs attention", () => {
  const observe = observer("github")
  const run = (id: number, workflow: string, head_sha: string, conclusion: string) => ({
    path: ".github/workflows/" + workflow + ".yml",
    name: workflow,
    id,
    head_sha,
    run_number: id,
    conclusion,
    head_branch: "main",
  })
  const source = { workflow_runs: [run(12, "site", "abc", "failure"), run(11, "ci", "abc", "success"), run(10, "ci", "def", "failure")] }
  const latest = observe({}, source)
  expect(latest.title).toBe("Pages #12 failure · Checks #11 success")
  expect(latest.attention.map((entry) => entry.url)).toEqual(["./github?commit=abc&run=12"])
  expect(observe({ commit: "def" }, source).attention).toHaveLength(1)
  expect(observe({ q: "missing" }, source).attention).toHaveLength(0)
  expect(() => observe({ run: "9" }, source)).toThrow()
})
