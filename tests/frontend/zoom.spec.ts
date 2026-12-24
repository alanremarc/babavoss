// Unit tests for the frontend Salience 5-level zoom grammar and ancestor trail builder

import { describe, expect, it } from "bun:test"
import { parseZoom, pathOf, trailOf } from "../../frontend/core/zoom.ts"
import type { SkillDetailView } from "../../sdk/contracts/index.ts"

const SAMPLE_DETAIL: SkillDetailView = {
  at: "/-/tools/sample-craft",
  slug: "sample-craft",
  title: "Sample Craft",
  path: "/tmp/sample-craft",
  hasFirmware: false,
  thesis: "Keep root prompt clean",
  boundary: "Never touch real folder",
  mapped: true,
  draft: false,
  status: "ok",
  budget: { rootLines: 40, gatedLines: 20, mappedAnchors: 2, unmappedHeadings: [] },
  framings: [
    {
      id: "f-1",
      name: "Core framing",
      when: "Always",
      stance: "Concise",
      gate: "always",
      flagged: false,
    },
  ],
  situations: [],
  cues: [],
  leaps: [
    {
      id: "l-2",
      framing: "f-1",
      naive: "Read all files",
      leap: "Locate first",
      consequence: "Context overflow",
      flagged: false,
    },
  ],
  taste: [],
  diagnostics: [],
  files: [],
}

describe("frontend Salience zoom grammar", () => {
  it("parses all 5 zoom levels cleanly", () => {
    expect(parseZoom("/?folder=/work/shop")).toEqual({ level: 1, kind: "folder" })
    expect(parseZoom("/-/tools/review?folder=/work/shop")).toEqual({ level: 2, kind: "tool", slug: "review" })
    expect(parseZoom("/-/tools/review/framings/f-1")).toEqual({
      level: 3,
      kind: "framing",
      slug: "review",
      framing: "f-1",
    })
    expect(parseZoom("/-/tools/review/leaps/l-2")).toEqual({
      level: 4,
      kind: "primitive",
      slug: "review",
      section: "leap",
      id: "l-2",
    })
    expect(parseZoom("/-/tools/review/source/ui/14")).toEqual({
      level: 5,
      kind: "source",
      slug: "review",
      doc: "ui",
      line: 14,
    })
    expect(parseZoom("/-/tools/review/rethink")).toEqual({
      level: 3,
      kind: "rethink",
      slug: "review",
    })
  })

  it("builds 4-step ancestor trails from a primitive zoom", () => {
    const trail = trailOf(
      { level: 4, kind: "primitive", slug: "sample-craft", section: "leap", id: "l-2" },
      SAMPLE_DETAIL,
    )

    expect(trail.map((s) => s.level)).toEqual([1, 2, 3, 4])
    expect(pathOf(trail[0]!)).toBe("/")
    expect(pathOf(trail[1]!)).toBe("/-/tools/sample-craft")
  })
})
