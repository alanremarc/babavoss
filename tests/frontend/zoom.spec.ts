// Unit tests for the frontend Salience 5-level zoom grammar and ancestor trail builder

import { describe, expect, it } from "bun:test"
import { parseZoom, pathOf, trailOf, type SkillDetailView } from "../../frontend/skills/salience/index.ts"

const SAMPLE_DETAIL: SkillDetailView = {
  at: "/skills/sample-craft",
  slug: "sample-craft",
  title: "Sample Craft",
  path: "/tmp/sample-craft",
  hasBaba: false,
  thesis: "Keep root prompt clean",
  boundary: "Never touch real home",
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
  winces: [],
  diagnostics: [],
  files: [],
}

describe("frontend Salience zoom grammar", () => {
  it("parses all 5 zoom levels cleanly", () => {
    expect(parseZoom("/skills")).toEqual({ level: 1, kind: "workspace" })
    expect(parseZoom("/skills/surface")).toEqual({ level: 2, kind: "skill", slug: "surface" })
    expect(parseZoom("/skills/surface/framings/f-1")).toEqual({
      level: 3,
      kind: "framing",
      slug: "surface",
      framing: "f-1",
    })
    expect(parseZoom("/skills/surface/leaps/l-2")).toEqual({
      level: 4,
      kind: "primitive",
      slug: "surface",
      section: "leap",
      id: "l-2",
    })
    expect(parseZoom("/skills/surface/source/ui/14")).toEqual({
      level: 5,
      kind: "source",
      slug: "surface",
      doc: "ui",
      line: 14,
    })
    expect(parseZoom("/skills/surface/rethink")).toEqual({
      level: 3,
      kind: "rethink",
      slug: "surface",
    })
  })

  it("builds 4-step ancestor trails from a primitive zoom", () => {
    const trail = trailOf(
      { level: 4, kind: "primitive", slug: "sample-craft", section: "leap", id: "l-2" },
      SAMPLE_DETAIL,
    )

    expect(trail.map((s) => s.level)).toEqual([1, 2, 3, 4])
    expect(pathOf(trail[0]!)).toBe("/skills")
    expect(pathOf(trail[1]!)).toBe("/skills/sample-craft")
  })
})
