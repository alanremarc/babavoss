// Unit specs for the pure Salience GFM parser, diagnostics analyzer, and 5-level zoom grammar

import { describe, expect, it } from "bun:test"
import { analyzePromptSkill, countLines, parseSkillDocs, parseZoom, pathOf, trailOf } from "../../src/core/index.ts"

const SAMPLE_SKILL_MD = `---
name: sample-craft
description: Design interactive surfaces with taste and zero drift.
---

# Sample Craft

> Every surface is a shared state machine rendered cleanly.

## Situations

- **Authoring a visual tool** -> [ui.md](references/ui.md)

## Design Discipline

> Keep every visual decision grounded in state.

- **Attend — explicit contracts:** single source of truth.
- **Mute — speculative abstractions:** extra wrappers blur ownership.
- ~~Disabling a button~~ -> **Omit its handle:** only offer legal actions.
- **Restraint > ornament:** every pixel earns its place.
  - **Reject:** chrome
  - **Prefer:** clarity

## Rules

- **Attend — robust clean code:** keep code clean and robust.
`

const SAMPLE_REF_MD = `# UI Reference

> Theme tokens flow from Baba Studio into every skill page.

- **Attend — babavoss/styles.css tokens:** zero hardcoded hex.
- ~~Polling settings~~ -> **Subscribe to live appearance_push:** instant theme sync.
`

describe("Salience GFM microscope core", () => {
  it("parses framings, situations, cues, leaps, taste, and diagnostics deterministically", () => {
    const files = [
      { file: "SKILL.md", lines: countLines(SAMPLE_SKILL_MD), text: SAMPLE_SKILL_MD },
      { file: "references/ui.md", lines: countLines(SAMPLE_REF_MD), text: SAMPLE_REF_MD },
    ]
    const parsed = parseSkillDocs("sample-craft", "Sample Craft", files)

    expect(parsed.framings.length).toBeGreaterThanOrEqual(2)
    expect(parsed.cues.some((c) => c.kind === "attend")).toBe(true)
    expect(parsed.cues.some((c) => c.kind === "mute")).toBe(true)
    expect(parsed.leaps.length).toBeGreaterThanOrEqual(2)
    expect(parsed.taste.length).toBe(1)
    expect(parsed.taste[0]?.winner).toBe("Restraint")
    expect(parsed.taste[0]?.loser).toBe("ornament")
    expect(parsed.taste[0]?.reject).toBe("chrome")
    expect(parsed.taste[0]?.prefer).toBe("clarity")

    const analyzed = analyzePromptSkill({
      slug: "sample-craft",
      title: "Sample Craft",
      path: "/tmp/sample-craft",
      home: false,
      hasBaba: true,
      files,
    })

    expect(analyzed.summary.hasBaba).toBe(true)
    expect(analyzed.summary.counts.attend).toBeGreaterThanOrEqual(2)
    expect(analyzed.summary.counts.mute).toBeGreaterThanOrEqual(1)
    expect(analyzed.summary.counts.leaps).toBe(parsed.leaps.length)
    expect(analyzed.summary.counts.taste).toBe(1)
    expect(analyzed.summary.budget.rootLines).toBe(countLines(SAMPLE_SKILL_MD))
    expect(analyzed.summary.budget.gatedLines).toBe(countLines(SAMPLE_REF_MD))
    expect(analyzed.detail.diagnostics.some((d) => d.code === "dead-heading")).toBe(true)
    expect(analyzed.detail.diagnostics.some((d) => d.code === "centroid-words")).toBe(true)
  })

  it("parses all 5 zoom levels and builds ancestor trails cleanly", () => {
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

    const files = [
      { file: "SKILL.md", lines: countLines(SAMPLE_SKILL_MD), text: SAMPLE_SKILL_MD },
      { file: "references/ui.md", lines: countLines(SAMPLE_REF_MD), text: SAMPLE_REF_MD },
    ]
    const analyzed = analyzePromptSkill({
      slug: "sample-craft",
      path: "/tmp/sample-craft",
      home: false,
      hasBaba: false,
      files,
    })
    const firstLeap = analyzed.detail.leaps[0]!
    const trail = trailOf(
      { level: 4, kind: "primitive", slug: "sample-craft", section: "leap", id: firstLeap.id },
      analyzed.detail,
    )

    expect(trail.map((s) => s.level)).toEqual([1, 2, 3, 4])
    expect(pathOf(trail[0]!)).toBe("/skills")
    expect(pathOf(trail[1]!)).toBe("/skills/sample-craft")
  })
})
