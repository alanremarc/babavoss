// Tests for Surface Checks: JUnit XML parsing of nested describe/test trees, failure extraction, behavioral narrative
// generation, fast spec discovery (excluding *.whole.spec.ts), and running real surface specs.
import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildChecksNarrative, findSurfaceSpecs, parseJunitXml, runSurfaceChecks } from "../../framework/tribe/src/checks.ts"

const dirs: string[] = []
const makeDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("surface checks", () => {
  it("parses nested JUnit XML suites, failures, and skipped cases into a behavioral scenario tree", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="3" assertions="9" failures="1" skipped="1" time="0.042">
  <testsuite name="spec/surface.spec.ts" file="spec/surface.spec.ts" tests="3" assertions="9" failures="1" skipped="1" time="0.040">
    <testsuite name="review queue" file="spec/surface.spec.ts" line="4" tests="3" assertions="9" failures="1" skipped="1" time="0">
      <testcase name="accepts a valid proposal &amp; notifies" classname="review queue" time="0.002" assertions="5" />
      <testcase name="rejects empty notes" classname="review queue" time="0.004" assertions="4">
        <failure message="Expected refusal">got written instead</failure>
      </testcase>
      <testcase name="handles archive export" classname="review queue" time="0" assertions="0">
        <skipped />
      </testcase>
    </testsuite>
  </testsuite>
</testsuites>`

    const parsed = parseJunitXml(xml, "queue")

    expect(parsed.total).toBe(3)
    expect(parsed.passed).toBe(1)
    expect(parsed.failed).toBe(1)
    expect(parsed.skipped).toBe(1)
    expect(parsed.assertions).toBe(9)
    expect(parsed.durationMs).toBe(42)
    expect(parsed.suites).toHaveLength(1)
    expect(parsed.suites[0]!.name).toBe("review queue")
    expect(parsed.suites[0]!.cases.map((c) => [c.name, c.status])).toEqual([
      ["accepts a valid proposal & notifies", "passed"],
      ["rejects empty notes", "failed"],
      ["handles archive export", "skipped"],
    ])
    expect(parsed.suites[0]!.cases[1]!.failure).toBe("Expected refusal\ngot written instead")
    expect(parsed.narrative).toBe("1 of 3 scenarios failing (1 passing, 9 assertions) covering review queue.")
  })

  it("handles > inside quoted attributes and preserves whitespace in failure output", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="bun test" tests="2" assertions="3" failures="1" skipped="0" time="0.010">
  <testsuite name="edge cases" file="spec/surface.spec.ts" tests="2" assertions="3" failures="1" skipped="0" time="0.010">
    <testcase name="a -> b &amp; c" classname='edge > cases' time="0.001" assertions="2" />
    <testcase name="formats diff > nicely" classname="edge cases" time="0.002" assertions="1">
      <failure message="Expected equality">
  expected: a -> b
  received:   c
</failure>
    </testcase>
  </testsuite>
</testsuites>`

    const parsed = parseJunitXml(xml, "edge")

    expect(parsed.total).toBe(2)
    expect(parsed.passed).toBe(1)
    expect(parsed.failed).toBe(1)
    expect(parsed.suites[0]!.cases.map((c) => c.name)).toEqual(["a -> b & c", "formats diff > nicely"])
    expect(parsed.suites[0]!.cases[1]!.failure).toBe("Expected equality\n  expected: a -> b\n  received:   c")
  })

  it("discovers only fast *.spec.ts files and skips *.whole.spec.ts", () => {
    const dir = makeDir("baba-check-specs-")

    mkdirSync(join(dir, "spec"), { recursive: true })
    writeFileSync(join(dir, "spec/surface.spec.ts"), "")
    writeFileSync(join(dir, "spec/preview.whole.spec.ts"), "")
    writeFileSync(join(dir, "spec/helper.ts"), "")

    expect(findSurfaceSpecs(dir)).toEqual(["spec/surface.spec.ts"])
    expect(buildChecksNarrative("demo", { total: 0, passed: 0, failed: 0, skipped: 0, assertions: 0 }, [])).toContain("No fast behavioral specs")
  })

  it("runs a real surface's fast specs and returns live passing scenario data", async () => {
    const dir = makeDir("baba-check-run-")

    mkdirSync(join(dir, "spec"), { recursive: true })
    writeFileSync(
      join(dir, "spec/surface.spec.ts"),
      `import { describe, expect, it } from "bun:test"\n` +
        `describe("canvas stories", () => {\n` +
        `  it("shows the active document", () => { expect(1 + 1).toBe(2) })\n` +
        `  it("keeps state across edits", () => { expect("ok").toBe("ok") })\n` +
        `})\n`
    )

    const result = await runSurfaceChecks(dir, "demo")

    expect(result.status).toBe("passed")
    expect(result.total).toBe(2)
    expect(result.passed).toBe(2)
    expect(result.failed).toBe(0)
    expect(result.assertions).toBe(2)
    expect(result.suites[0]!.name).toBe("canvas stories")
    expect(result.narrative).toBe("All 2 scenarios verified (2 assertions) covering canvas stories.")
  })

  it("coalesces concurrent runs for the same surface into a single in-flight check", async () => {
    const dir = makeDir("baba-check-dedup-")

    mkdirSync(join(dir, "spec"), { recursive: true })
    writeFileSync(
      join(dir, "spec/surface.spec.ts"),
      `import { describe, expect, it } from "bun:test"\n` +
        `describe("dedup", () => {\n` +
        `  it("passes", () => { expect(true).toBe(true) })\n` +
        `})\n`
    )

    const [a, b] = await Promise.all([runSurfaceChecks(dir, "dedup"), runSurfaceChecks(dir, "dedup")])

    expect(a).toBe(b)
    expect(a.status).toBe("passed")
  })
})
