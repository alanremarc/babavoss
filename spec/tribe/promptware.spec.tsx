// Specs for Edit Mode's Salience GFM Promptware analyzer (`salience-view.ts`) and Promptware UI (`promptware.tsx`).
import { describe, expect, it } from "bun:test"
import { renderToString } from "react-dom/server"
import type { PromptFile } from "../../framework/tribe/src/promptware.ts"
import { fronted, PromptwareView } from "../../framework/tribe/ui/edit/promptware.tsx"
import { analyzePromptware, parsePromptware, scopeOf, situationsOf } from "../../framework/tribe/ui/edit/salience-view.ts"

const file = (path: string, text: string): PromptFile => ({
  path,
  text,
  lines: text.split("\n").length - (text.endsWith("\n") ? 1 : 0),
})

const MAPPED_SKILL: PromptFile[] = [
  file(
    "SKILL.md",
    `---
name: demo
description: Demo skill for Salience GFM parsing.
---

# Demo Skill

> **Careful Editor:** Hold the codebase's own boundary before touching any code.
> **Boundary:** Stop before inventing public APIs not asked for.

## When editing a surface

- **Attend — The surface's own state:** Read live views before guessing shape.
- **Mute — Speculative refactors:** Touching nearby code widens the blast radius.
- ~~Assume local cache is fresh~~ → **Read live state first:** Stale assumptions corrupt writes.
- **Clarity > Cleverness:**
  - **Reject:** Dense one-liners hiding three side effects.
  - **Prefer:** Explicit steps with clear names.

## Deeper guides

- **When auditing prompts** → [Auditing](references/auditing.md)
`
  ),
  file(
    "references/auditing.md",
    `# Auditing Prompts

> **Salience Auditor:** Measure what competes for the model's attention window.

## When checking contrast

- **Attend — Competing defaults:** Flag every rule that fails to disarm a reflex.
- **Mute — Line-count vanity:** Short files can still be vague.
`
  ),
]

const PLAIN_SKILL: PromptFile[] = [
  file(
    "SKILL.md",
    `---
name: plain
description: A plain markdown skill with no salience syntax.
---

# Plain Skill

Run the command and inspect the output.
`
  ),
]

describe("salience-view parser & analyzer", () => {
  it("parses framings, situational moments, cues, leaps, taste pairs, and per-framing contrast", () => {
    const parsed = parsePromptware("demo", MAPPED_SKILL)

    expect(parsed.thesis).toContain("Hold the codebase's own boundary")
    expect(parsed.boundary).toContain("Stop before inventing public APIs")
    expect(parsed.framings.map((f) => [f.name, f.gate])).toEqual([
      ["Careful Editor", "always"],
      ["Salience Auditor", "reference"],
    ])
    expect(parsed.framings[1]?.when).toBe("When auditing prompts")
    expect(parsed.situations.map((s) => s.when)).toEqual(["When editing a surface", "When checking contrast"])
    expect(parsed.cues).toHaveLength(4)
    expect(parsed.leaps).toHaveLength(1)
    expect(parsed.taste).toHaveLength(1)
    expect(parsed.taste[0]).toMatchObject({
      winner: "Clarity",
      loser: "Cleverness",
      reject: "Dense one-liners hiding three side effects.",
      prefer: "Explicit steps with clear names.",
      situation: "When editing a surface",
    })

    const analyzed = analyzePromptware("demo", MAPPED_SKILL)

    expect(analyzed.mapped).toBe(true)
    expect(analyzed.framings[0]?.metrics).toMatchObject({ primitives: 4, attend: 1, mute: 1, overloaded: false })
    expect(analyzed.framings[0]?.metrics?.contrast).toBeGreaterThan(0)
    expect(analyzed.framings[1]?.metrics?.windowLines).toBe(MAPPED_SKILL[0]!.lines + MAPPED_SKILL[1]!.lines)
    expect(analyzed.diagnostics).toEqual([])

    const scope = scopeOf(analyzed, analyzed.framings[0]!.id)!
    const groups = situationsOf(scope)

    expect(groups).toHaveLength(1)
    expect(groups[0]?.when).toBe("When editing a surface")
    expect(groups[0]?.primitives).toHaveLength(4)
  })

  it("flags dead-heading, aperture-overload, kv-leakage, strawman-taste, and unanchored-taste diagnostics", () => {
    const noisy = [
      file(
        "SKILL.md",
        `---
name: noisy
description: Overloaded skill.
---

> **First Always:** One standing lens.

> **Second Always:** A colliding standing lens.

## Salience field

- **Attend — Signal one:** Reason 1.
- **Attend — Signal two:** Reason 2.
- **Attend — Signal three:** Reason 3.
- **Attend — Signal four:** Reason 4.
- **Attend — Signal five:** Reason 5.
- **Attend — Signal six:** Reason 6.
- **Speed > Messy code:**
`
      ),
    ]
    const analyzed = analyzePromptware("noisy", noisy)
    const codes = analyzed.diagnostics.map((d) => d.code)

    expect(codes).toContain("kv-leakage")
    expect(codes).toContain("dead-heading")
    expect(codes).toContain("aperture-overload")
    expect(codes).toContain("blind-prior")
    expect(codes).toContain("unanchored-taste")
    expect(codes).toContain("strawman-taste")
    expect(analyzed.deadHeadingLines["SKILL.md"]?.size).toBe(1)
    expect(analyzed.framings[1]?.metrics?.overloaded).toBe(true)
  })

  it("treats plain Markdown skills with zero Salience GFM primitives as unmapped", () => {
    const analyzed = analyzePromptware("plain", PLAIN_SKILL)

    expect(analyzed.mapped).toBe(false)
    expect(analyzed.framings).toEqual([])
    expect(analyzed.cues).toEqual([])
    expect(analyzed.diagnostics).toEqual([])
  })
})

describe("PromptwareView rendering", () => {
  it("renders the Salience lens rail, situational moments, primitives, and grounded source links for mapped skills", () => {
    const html = renderToString(<PromptwareView surface="demo" files={MAPPED_SKILL} />)

    expect(html).toContain('data-mapped="true"')
    expect(html).toContain('data-slot="promptware-lens"')
    expect(html).toContain("Careful Editor")
    expect(html).toContain("Salience Auditor")
    expect(html).toContain("When editing a surface")
    expect(html).toContain('data-primitive="attend"')
    expect(html).toContain('data-primitive="mute"')
    expect(html).toContain('data-primitive="leap"')
    expect(html).toContain('data-primitive="taste"')
    expect(html).toContain("Clarity")
    expect(html).toContain("Cleverness")
    expect(html).toContain("SKILL.md:")
    expect(html).toContain("references/auditing.md")
  })

  it("falls back cleanly to fronted YAML facts and Markdown body for unmapped skills", () => {
    expect(fronted(PLAIN_SKILL[0]!.text).facts).toEqual([
      ["name", "plain"],
      ["description", "A plain markdown skill with no salience syntax."],
    ])

    const html = renderToString(<PromptwareView surface="plain" files={PLAIN_SKILL} />)

    expect(html).toContain('data-slot="promptware"')
    expect(html).not.toContain('data-mapped="true"')
    expect(html).toContain("A plain markdown skill with no salience syntax.")
    expect(html).toContain("Run the command and inspect the output.")
  })
})
