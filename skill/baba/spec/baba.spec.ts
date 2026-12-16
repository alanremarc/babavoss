// Stories and unit specs for the microscope, the root skill's baba at /skills: deterministic Salience GFM parser, live workspace-synced auto-mapping,
// flag/wince survival across rescans, draft-only upsert refusal on disk skills, all 7 diagnostics, disk discovery,
// and the zoom ladder: each magnification read at its own route, with the way out and the way beside.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "bun:test"
import { story } from "babavoss/core"
import { countLines, parseFrontmatter, scanWorkspaceSkills } from "../src/disk.ts"
import { parseSkillDocs } from "../src/parser.ts"
import microscope, { type SkillsView, type SkillDetailView } from "../src/baba.ts"
import { docKey, parseZoom, pathOf, paths, snapLevel, trailOf, type Zoom } from "../src/zoom.ts"

const isWatch = (c: { kind: string }) => c.kind === "watch-workspace"
const isScan = (c: { kind: string }) => c.kind === "scan-workspace"
const isReadFiles = (c: { kind: string }) => c.kind === "read-skill-files"

const doc = (file: string, text: string) => ({ file, lines: countLines(text), text })

const cleanDraftSpec = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    slug: "promptware",
    title: "Promptware",
    thesis: "Keep always-loaded prompts surgical and route situational knowledge behind gates.",
    boundary: "Applies to skill authoring and instruction audits, not runtime code.",
    framings: [
      {
        id: "audit",
        name: "Instruction Audit",
        when: "reviewing existing SKILL.md",
        stance: "Treat every always-loaded token as competing for KV attention.",
        gate: "always",
        source: { file: "SKILL.md", line: 4 },
      },
      {
        id: "author",
        name: "Skill Authoring",
        when: "creating a new skill",
        stance: "Push procedures into references and keep triggers concrete.",
        gate: "reference",
        source: { file: "references/author.md", line: 1 },
      },
    ],
    cues: [
      {
        id: "gate-boundary",
        kind: "attend",
        framing: "audit",
        signal: "Unconditional situational blocks in SKILL.md",
        why: "Two loaded framings bleed across attention heads.",
        source: { file: "SKILL.md", line: 8 },
      },
      {
        id: "no-politeness-pad",
        kind: "mute",
        framing: "",
        signal: "Adding generic checklists to look thorough",
        why: "Restates LLM base priors and bloats the root context.",
        source: { file: "SKILL.md", line: 12 },
      },
    ],
    leaps: [
      {
        id: "gate-over-compress",
        framing: "audit",
        naive: "Trim wording to save lines",
        leap: "Move whole situational branches behind a reference gate",
        consequence: "Unchosen modes drop to zero KV cost instead of 50%.",
        source: { file: "SKILL.md", line: 16 },
      },
    ],
    taste: [
      {
        id: "signal-over-coverage",
        framing: "",
        winner: "Contrastive thresholds",
        loser: "Exhaustive taxonomy",
        reject: "Write clear, comprehensive guidelines for every case.",
        prefer: "Show one concrete reject/prefer pair at the boundary.",
        source: { file: "SKILL.md", line: 20 },
      },
    ],
    ...overrides,
  })

describe("Salience GFM parser", () => {
  test("deterministically parses all primitives, gates, continuations, code-fence immunity, and salience vs mechanics budget", () => {
    const rootText = [
      "---",
      "name: blast",
      "description: Map change impact.",
      "---",
      "# Blast Radius",
      "",
      "> **Change Mapper:** Read the reach map before opening individual diffs.",
      "> Trace entry points from callers down to touched exports.",
      "",
      "> **Boundary:** Applies to pre-review diff mapping, not runtime profiling.",
      "",
      "## Gates",
      "- **Writing a review:** → [references/review.md](references/review.md)",
      "- **Auditing security:** -> read [security guide](./references/security.md)",
      "- **Checking hostility:** → (member) **Attacker:** Assume untrusted input on every boundary.",
      "- **Inspecting live tree:** -> (surface) Render impact without editing files.",
      "",
      "## Salience Field",
      "- **Attend — Package entry points:** Callers outside the touched folder set the true blast radius.",
      "  Verify exported symbols before reading internals.",
      "- **Mute — Formatting churn:** Ignore whitespace-only rewrites when sizing risk.",
      "",
      "## Judgement",
      "- ~~Read every changed file top to bottom~~ → **Read down the reach map:** Focus review time on boundary callers first.",
      "  Skip generated fixtures until the public surface is verified.",
      "",
      "## Taste",
      "- **Entry-level impact > File-by-file summary:**",
      "  - **Reject:** List every modified file alphabetically with line counts.",
      "  - **Prefer:** Group touched files under the exported entry they can break.",
      "",
      "```markdown",
      "> **Fake Fence Posture:** Must be ignored inside code fences.",
      "- **Attend — Fake signal:** Ignored.",
      "- ~~Fake naive~~ → **Fake leap:** Ignored.",
      "- **Fake > Other:**",
      "  - **Reject:** Ignored.",
      "```",
      "",
      "Plain mechanics paragraph explaining CLI invocation.",
    ].join("\n")

    const reviewRefText = [
      "# Review Walkthrough",
      "",
      "> Walk one boundary at a time before issuing a verdict.",
      "",
      "- **Attend — Breaking exports:** Any signature change on a public entry.",
    ].join("\n")

    const securityRefText = [
      "# Security Checklist",
      "",
      "- **Mute — Style nits:** Never bury a boundary bypass under lint noise.",
    ].join("\n")

    const parsed = parseSkillDocs("blast", "Blast Radius", [
      doc("references/security.md", securityRefText),
      doc("SKILL.md", rootText),
      doc("references/review.md", reviewRefText),
    ])

    // Thesis comes from the first framing blockquote in SKILL.md; boundary is NOT treated as a framing.
    expect(parsed.thesis).toBe("Read the reach map before opening individual diffs. Trace entry points from callers down to touched exports.")
    expect(parsed.boundary).toBe("Applies to pre-review diff mapping, not runtime profiling.")

    // Framings: SKILL.md always framing, 2 inline gates (member + baba), review.md unnamed blockquote framing, security.md synthesized ref framing.
    expect(parsed.framings.map((f) => [f.id, f.name, f.gate, f.when])).toEqual([
      ["change-mapper", "Change Mapper", "always", "Always active when skill loads"],
      ["attacker", "Attacker", "member", "Checking hostility"],
      ["inspecting-live-tree", "Inspecting live tree", "surface", "Inspecting live tree"],
      ["review-walkthrough", "Review Walkthrough", "reference", "Writing a review"],
      ["security-checklist", "Security Checklist", "reference", "Auditing security"],
    ])
    expect(parsed.framings[0]?.source?.line).toBe(7)
    expect(parsed.framings[1]?.stance).toBe("Assume untrusted input on every boundary.")
    expect(parsed.framings[2]?.stance).toBe("Render impact without editing files.")
    expect(parsed.framings[3]?.stance).toBe("Walk one boundary at a time before issuing a verdict.")
    expect(parsed.framings[4]?.source).toEqual({
      file: "SKILL.md",
      line: 14,
      quote: "- **Auditing security:** -> read [security guide](./references/security.md)",
    })

    // Cues (with activeFramingId scoping, continuation joining, and zero fenced leaks).
    expect(parsed.cues.map((c) => [c.id, c.kind, c.framing, c.signal, c.why])).toEqual([
      [
        "package-entry-points",
        "attend",
        "change-mapper",
        "Package entry points",
        "Callers outside the touched folder set the true blast radius. Verify exported symbols before reading internals.",
      ],
      ["formatting-churn", "mute", "change-mapper", "Formatting churn", "Ignore whitespace-only rewrites when sizing risk."],
      ["breaking-exports", "attend", "review-walkthrough", "Breaking exports", "Any signature change on a public entry."],
      ["style-nits", "mute", "security-checklist", "Style nits", "Never bury a boundary bypass under lint noise."],
    ])

    // Leaps (with continuation line).
    expect(parsed.leaps).toHaveLength(1)
    expect(parsed.leaps[0]).toMatchObject({
      id: "read-down-the-reach-map",
      framing: "change-mapper",
      naive: "Read every changed file top to bottom",
      leap: "Read down the reach map",
      consequence: "Focus review time on boundary callers first. Skip generated fixtures until the public surface is verified.",
      source: { file: "SKILL.md", line: 24 },
    })

    // Taste axis + Reject / Prefer pair.
    expect(parsed.taste).toHaveLength(1)
    expect(parsed.taste[0]).toMatchObject({
      id: "entry-level-impact-over-file-by-file-summary",
      framing: "change-mapper",
      winner: "Entry-level impact",
      loser: "File-by-file summary",
      reject: "List every modified file alphabetically with line counts.",
      prefer: "Group touched files under the exported entry they can break.",
      source: { file: "SKILL.md", line: 28 },
    })

    // Exact line classification.
    expect(parsed.lineKinds["SKILL.md"]?.[1]).toBe("meta")
    expect(parsed.lineKinds["SKILL.md"]?.[5]).toBe("heading")
    expect(parsed.lineKinds["SKILL.md"]?.[7]).toBe("framing")
    expect(parsed.lineKinds["SKILL.md"]?.[8]).toBe("framing")
    expect(parsed.lineKinds["SKILL.md"]?.[10]).toBe("boundary")
    expect(parsed.lineKinds["SKILL.md"]?.[13]).toBe("gate")
    expect(parsed.lineKinds["SKILL.md"]?.[15]).toBe("gate")
    expect(parsed.lineKinds["SKILL.md"]?.[19]).toBe("attend")
    expect(parsed.lineKinds["SKILL.md"]?.[20]).toBe("attend")
    expect(parsed.lineKinds["SKILL.md"]?.[21]).toBe("mute")
    expect(parsed.lineKinds["SKILL.md"]?.[24]).toBe("leap")
    expect(parsed.lineKinds["SKILL.md"]?.[25]).toBe("leap")
    expect(parsed.lineKinds["SKILL.md"]?.[28]).toBe("taste")
    expect(parsed.lineKinds["SKILL.md"]?.[29]).toBe("taste")
    expect(parsed.lineKinds["SKILL.md"]?.[30]).toBe("taste")
    expect(parsed.lineKinds["SKILL.md"]?.[32]).toBe("mechanics")
    expect(parsed.lineKinds["SKILL.md"]?.[33]).toBe("mechanics")
    expect(parsed.lineKinds["SKILL.md"]?.[40]).toBe("mechanics")
  })

  test("a reference gates a sibling by its bare file name, also one that sorts before it, and a fenced example gates nothing", () => {
    const parsed = parseSkillDocs("ladder", "Ladder", [
      doc("SKILL.md", "# Ladder\n\n> **Operator:** Hold the top.\n\n- **Building a thing** → [references/work.md](references/work.md)\n"),
      doc(
        "references/work.md",
        [
          "# Work",
          "",
          "> **Architect:** Settle the top first.",
          "",
          "- **The page moves** → [page.md](page.md)",
          "- **Itself again** → [work.md](work.md)",
          "",
          "```md",
          "- **An example** → [ghost.md](ghost.md)",
          "```",
        ].join("\n"),
      ),
      doc("references/page.md", "# Page\n\n> **Crafter:** Draw what the view offers.\n\n- **Mute — Chrome:** Draw no banner.\n"),
      doc("references/ghost.md", "# Ghost\n\n> **Ghost:** Never gated.\n"),
    ])

    expect(parsed.framings.map((f) => [f.id, f.gate, f.when])).toEqual([
      ["operator", "always", "Always active when skill loads"],
      ["ghost", "reference", ""],
      ["crafter", "reference", "The page moves"],
      ["architect", "reference", "Building a thing"],
    ])
    expect(parsed.lineKinds["references/work.md"]?.[5]).toBe("gate")
    expect(parsed.lineKinds["references/work.md"]?.[6]).not.toBe("gate")
    expect(parsed.lineKinds["references/work.md"]?.[9]).toBe("mechanics")
  })

  test("parses top-level bullet Boundary and falls back to references when SKILL.md omits Boundary", () => {
    const parsed = parseSkillDocs("scope", "Scope", [
      doc("SKILL.md", "# Scope\n\n> Keep it tight.\n"),
      doc("references/rules.md", "# Rules\n\n- **Boundary:** Only applies to local workspaces.\n"),
    ])

    expect(parsed.boundary).toBe("Only applies to local workspaces.")
    expect(parsed.lineKinds["references/rules.md"]?.[3]).toBe("boundary")
  })
})

describe("the microscope", () => {
  test("a skill found in the person's home folders is marked home, the package's own root skill never", async () => {
    const { agent, world } = story(microscope)

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        { slug: "mine", title: "Mine", path: ".agents/skills/mine", files: [doc("SKILL.md", "# Mine\n")] },
        { slug: "omarchy", title: "Omarchy", path: "~/.claude/skills/omarchy", files: [doc("SKILL.md", "# Omarchy\n")] },
        { slug: "babavoss", title: "Babavoss", path: "~/.bun/install/global/node_modules/babavoss/skill", files: [doc("SKILL.md", "# Babavoss\n")] },
      ],
    })

    const root = agent.sees("/skills") as unknown as SkillsView

    expect(Object.fromEntries(root.skills.map((s) => [s.slug, s.home]))).toEqual({ mine: false, omarchy: true, babavoss: false })
  })

  test("workspace-synced auto-populates skills from Salience GFM with zero upsert and preserves human flags and winces across edits", async () => {
    const { agent, person, world } = story(microscope)
    const v1Text = [
      "# Blast",
      "",
      "> **Change Mapper:** Trace entry points before reading file diffs.",
      "",
      "- **Boundary:** Pre-review diff analysis only.",
      "- **Attend — Public exports:** Check every caller of changed exports.",
      "- **Mute — Formatting churn:** Ignore whitespace diffs.",
      "- ~~Read every diff line by line~~ → **Read down the reach map:** Start from package entries.",
      "- **Entry-level impact > File-by-file summary:**",
      "  - **Reject:** List every modified file alphabetically.",
      "  - **Prefer:** Group files under the entry they reach.",
    ].join("\n")

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "plain-prose",
          title: "Plain Prose",
          path: ".agents/skills/plain-prose",
          files: [doc("SKILL.md", "# Plain Prose\n\n## Overview\nJust regular instructions without Salience GFM.\n")],
        },
        {
          slug: "blast",
          title: "Blast",
          path: ".agents/skills/blast",
          files: [doc("SKILL.md", v1Text)],
        },
      ],
    })

    // Mapped disk skill sorts before unmapped prose skill, with zero upsert calls.
    const root = agent.sees("/skills") as unknown as SkillsView

    expect(root.project).toBe("babavoss")
    expect(root.skills.map((s) => [s.slug, s.mapped, s.draft, s.status])).toEqual([
      ["blast", true, false, "ok"],
      ["plain-prose", false, false, "draft"],
    ])

    const initial = agent.sees("/skills/blast") as unknown as SkillDetailView

    expect(initial.draft).toBe(false)
    expect(initial.thesis).toBe("Trace entry points before reading file diffs.")
    expect(initial.boundary).toBe("Pre-review diff analysis only.")
    expect(initial.leaps[0]?.id).toBe("read-down-the-reach-map")
    expect(initial.files[0]?.kinds?.[2]).toBe("framing")

    // Human flags a leap and a cue, and logs a wince.
    expect(await person.call("/skills/blast", "flag", { slug: "blast", section: "leap", id: "read-down-the-reach-map" })).toMatchObject({ outcome: "written" })
    expect(await person.call("/skills/blast", "flag", { slug: "blast", section: "cue", id: "public-exports" })).toMatchObject({ outcome: "written" })
    expect(await person.call("/skills/blast", "wince", { slug: "blast", text: "Skipped indirect re-exports", context: "barrel file" })).toMatchObject({
      outcome: "written",
    })

    // File is edited on disk and re-synced: revised copy is parsed, while human flags & winces survive!
    const v2Text = [
      "# Blast",
      "",
      "> **Change Mapper:** Trace entry points and barrel re-exports before reading diffs.",
      "",
      "- **Boundary:** Pre-review diff analysis only.",
      "- **Attend — Public exports:** Check direct callers and barrel re-exports.",
      "- **Mute — Formatting churn:** Ignore whitespace diffs.",
      "- ~~Read every diff line by line~~ → **Read down the reach map:** Follow exported symbols first.",
      "- **Entry-level impact > File-by-file summary:**",
      "  - **Reject:** List every modified file alphabetically.",
      "  - **Prefer:** Group files under the entry they reach.",
      "",
      "Extra mechanics note on disk.",
    ].join("\n")

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "blast",
          title: "Blast",
          path: ".agents/skills/blast",
          files: [doc("SKILL.md", v2Text)],
        },
      ],
    })

    const updated = agent.sees("/skills/blast") as unknown as SkillDetailView

    expect(updated.thesis).toBe("Trace entry points and barrel re-exports before reading diffs.")
    expect(updated.leaps[0]?.consequence).toBe("Follow exported symbols first.")
    expect(updated.leaps[0]?.flagged).toBe(true)
    expect(updated.cues.find((c) => c.id === "public-exports")?.flagged).toBe(true)
    expect(updated.cues.find((c) => c.id === "formatting-churn")?.flagged).toBe(false)
    expect(updated.winces).toHaveLength(1)
    expect(updated.winces[0]?.text).toBe("Skipped indirect re-exports")
  })

  test("refuses upsert on disk-backed skills while allowing upsert on unbound drafts", async () => {
    const { agent, person, world } = story(microscope)

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "files",
          title: "Files",
          path: ".agents/skills/files",
          files: [doc("SKILL.md", "# Files\n\n> Show files cleanly.\n")],
        },
      ],
    })

    const refused = await agent.call("/skills", "upsert", { spec: cleanDraftSpec({ slug: "files" }) })

    expect(refused).toMatchObject({ outcome: "refused" })
    if (refused.outcome === "refused") {
      expect(refused.reason).toContain("parsed deterministically")
      expect(refused.reason).toContain(".agents/skills/files/SKILL.md")
    }

    // Unbound draft (no disk files) is allowed via upsert and marked draft: true.
    expect(
      await agent.call("/skills", "upsert", {
        spec: JSON.stringify({
          slug: "canvas-draft",
          thesis: "Lay out systems spatially.",
          framings: [{ name: "Spatial Layout", when: "explaining architecture", stance: "Foreground hierarchy.", gate: "always" }],
          cues: [
            { kind: "attend", signal: "Primary flow direction", why: "Anchors reading order." },
            { kind: "mute", signal: "Primary flow direction", why: "Duplicate slug auto-dedupes." },
          ],
          leaps: [{ naive: "List nodes vertically", leap: "Group by boundary", consequence: "Cuts visual scan time." }],
          taste: [{ winner: "Signal density", loser: "Complete inventory", reject: "Every helper function.", prefer: "Core seams only." }],
        }),
      }),
    ).toMatchObject({ outcome: "written" })

    const created = agent.sees("/skills/canvas-draft") as unknown as SkillDetailView

    expect(created.draft).toBe(true)
    expect(created.framings[0]?.id).toBe("spatial-layout")
    expect(created.cues.map((c) => c.id)).toEqual(["primary-flow-direction", "primary-flow-direction-2"])
    expect(created.leaps[0]?.id).toBe("group-by-boundary")
    expect(created.taste[0]?.id).toBe("signal-density-over-complete-inventory")

    // Human flags and winces survive re-upsert on unbound drafts too.
    expect(await person.call("/skills/canvas-draft", "flag", { slug: "canvas-draft", section: "framing", id: "spatial-layout" })).toMatchObject({
      outcome: "written",
    })
    expect(await person.call("/skills/canvas-draft", "wince", { slug: "canvas-draft", text: "Overlapping badges" })).toMatchObject({ outcome: "written" })

    expect(
      await agent.call("/skills", "upsert", {
        spec: JSON.stringify({
          slug: "canvas-draft",
          path: ".local/skills/canvas-draft",
          thesis: "Revised draft thesis.",
          framings: [{ id: "spatial-layout", name: "Spatial Layout", when: "explaining architecture", stance: "Revised stance.", gate: "always" }],
        }),
      }),
    ).toMatchObject({ outcome: "written" })

    expect(world.commands().some(isReadFiles)).toBe(true)

    const beforeDisk = agent.sees("/skills/canvas-draft") as unknown as SkillDetailView

    expect(beforeDisk.framings[0]?.flagged).toBe(true)
    expect(beforeDisk.winces).toHaveLength(1)

    // Once skill-files-read delivers disk files, deterministic parsing takes over and draft flips to false.
    await world.settle(isReadFiles, {
      kind: "skill-files-read",
      slug: "canvas-draft",
      path: ".local/skills/canvas-draft",
      files: [doc("SKILL.md", "# Canvas\n\n> **Spatial Layout:** Parsed from disk.\n")],
    })

    const afterDisk = agent.sees("/skills/canvas-draft") as unknown as SkillDetailView

    expect(afterDisk.draft).toBe(false)
    expect(afterDisk.thesis).toBe("Parsed from disk.")
    expect(afterDisk.framings[0]?.flagged).toBe(true)
    expect(afterDisk.winces).toHaveLength(1)
    expect(await agent.call("/skills", "upsert", { spec: cleanDraftSpec({ slug: "canvas-draft" }) })).toMatchObject({ outcome: "refused" })
  })

  test("computes all 7 deterministic diagnostics directly from parsed Salience GFM", async () => {
    const { agent, world } = story(microscope)
    const bloatedLines = [
      "---",
      "name: bloated-skill",
      "---",
      "# Bloated Skill",
      "",
      "> **Mode A:** First unconditionally loaded posture.",
      "",
      "## Salience Field",
      "> **Mode B:** Second colliding always-loaded posture in SKILL.md.",
      "Write clean and modern code with best practices.",
      "- **Attend — Only foreground:** No mute cue declared anywhere.",
      "- **Directness > Ceremony:**",
      "  - **Prefer:** Say it directly.",
      "- **Simplicity > Messy broken code:**",
      "  - **Reject:** Spaghetti.",
      "  - **Prefer:** Flat modules.",
      "```md",
      "Ignore elegant and seamless inside fenced blocks.",
      "```",
      "",
      "## Unmapped Prose",
      "This whole section has no salience primitive or anchor.",
      ...Array.from({ length: 76 }, (_, i) => `filler line ${i + 1}`),
    ]
    const skillText = `${bloatedLines.join("\n")}\n`

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "bloated-skill",
          title: "Bloated Skill",
          path: ".agents/skills/bloated-skill",
          files: [doc("SKILL.md", skillText)],
        },
      ],
    })

    const view = agent.sees("/skills/bloated-skill") as unknown as SkillDetailView
    const codes = view.diagnostics.map((d) => d.code)

    expect(codes).toContain("kv-leakage")
    expect(codes).toContain("root-bloat")
    expect(codes).toContain("blind-prior")
    expect(codes).toContain("unanchored-taste")
    expect(codes).toContain("strawman-taste")
    expect(codes).toContain("centroid-words")
    expect(codes).toContain("unmapped-sections")
    expect(codes).toContain("dead-heading")

    const centroid = view.diagnostics.find((d) => d.code === "centroid-words")!

    expect(centroid.line).toBe(10)
    expect(centroid.detail).toContain("clean")
    expect(centroid.detail).toContain("modern")
    expect(centroid.detail).toContain("best practices")
    expect(centroid.detail).not.toContain("elegant")
    expect(centroid.detail).not.toContain("seamless")

    expect(view.budget.unmappedHeadings).toEqual([{ heading: "Unmapped Prose", file: "SKILL.md", line: 21 }])
    expect(view.status).toBe("warn")

    // Fixing the markdown on disk clears kv-leakage, blind-prior, unanchored-taste, strawman-taste, centroid-words, root-bloat, and unmapped-sections.
    const fixedText = [
      "# Bloated Skill",
      "",
      "> **Mode A:** Single rooted posture.",
      "",
      "## Gates",
      "- **Mode B work:** → [references/mode-b.md](references/mode-b.md)",
      "",
      "## When trimming bloated prompts",
      "- **Attend — Only foreground:** Explicit trigger.",
      "- **Mute — Filler prose:** Disarms verbosity.",
      "- **Directness > Ceremony:**",
      "  - **Reject:** Indirect hedging.",
      "  - **Prefer:** Say it directly.",
    ].join("\n")

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "bloated-skill",
          title: "Bloated Skill",
          path: ".agents/skills/bloated-skill",
          files: [doc("SKILL.md", fixedText), doc("references/mode-b.md", "# Mode B\n\n> Gated posture.\n")],
        },
      ],
    })

    const fixed = agent.sees("/skills/bloated-skill") as unknown as SkillDetailView

    expect(fixed.diagnostics).toEqual([])
    expect(fixed.budget.unmappedHeadings).toEqual([])
    expect(fixed.status).toBe("ok")
  })

  test("human flag toggle and wince -> resolve_wince -> reopen distillation loop update status", async () => {
    const { agent, person } = story(microscope)

    expect(await agent.call("/skills", "upsert", { spec: cleanDraftSpec() })).toMatchObject({ outcome: "written" })
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).status).toBe("ok")

    // Flagging a leap flips status to warn; unflagging returns ok.
    expect(await person.call("/skills/promptware", "flag", { slug: "promptware", section: "leap", id: "gate-over-compress" })).toMatchObject({
      outcome: "written",
    })
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).status).toBe("warn")
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).leaps[0]?.flagged).toBe(true)

    expect(await person.call("/skills/promptware", "flag", { slug: "promptware", section: "leap", id: "gate-over-compress" })).toMatchObject({
      outcome: "written",
    })
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).status).toBe("ok")

    // Log a wince via root log_wince (and on a brand-new placeholder slug), then resolve & reopen.
    expect(await person.call("/skills", "log_wince", { slug: "promptware", text: "Agent rewrote whole file instead of editing", context: "small fix" })).toMatchObject(
      { outcome: "written" },
    )
    expect(await person.call("/skills", "log_wince", { slug: "new-draft", text: "Placeholder wince" })).toMatchObject({ outcome: "written" })

    const withWince = agent.sees("/skills/promptware") as unknown as SkillDetailView

    expect(withWince.status).toBe("warn")
    expect(withWince.winces).toEqual([{ id: 1, text: "Agent rewrote whole file instead of editing", context: "small fix", actor: "person", resolvedBy: "" }])

    const placeholder = agent.sees("/skills/new-draft") as unknown as SkillDetailView

    expect(placeholder.mapped).toBe(false)
    expect(placeholder.draft).toBe(true)
    expect(placeholder.status).toBe("warn")

    // Resolve with default "distilled" clears warn status.
    expect(await agent.call("/skills/promptware", "resolve_wince", { slug: "promptware", id: 1 })).toMatchObject({ outcome: "written" })
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).winces[0]?.resolvedBy).toBe("distilled")
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).status).toBe("ok")

    // Reopen with empty by="".
    expect(await person.call("/skills/promptware", "resolve_wince", { slug: "promptware", id: 1, by: "" })).toMatchObject({ outcome: "written" })
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).winces[0]?.resolvedBy).toBe("")
    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).status).toBe("warn")
  })

  test("a judge's wince carries the name of its framing, which the baba is not told otherwise, and the form it lands as", async () => {
    const { agent } = story(microscope)

    expect(await agent.call("/skills", "upsert", { spec: cleanDraftSpec() })).toMatchObject({ outcome: "written" })
    expect(
      await agent.call("/skills/promptware", "wince", { slug: "promptware", text: "A cold model already reads before it edits", context: "SKILL.md:12", judge: " cold-model ", kind: "cut" }),
    ).toMatchObject({ outcome: "written" })
    expect(await agent.call("/skills", "log_wince", { slug: "promptware", text: "No judge behind this one" })).toMatchObject({ outcome: "written" })

    expect((agent.sees("/skills/promptware") as unknown as SkillDetailView).winces).toEqual([
      { id: 1, text: "A cold model already reads before it edits", context: "SKILL.md:12", actor: "agent", judge: "cold-model", kind: "cut", resolvedBy: "" },
      { id: 2, text: "No judge behind this one", context: "", actor: "agent", resolvedBy: "" },
    ])
    expect(await agent.call("/skills/promptware", "wince", { slug: "promptware", text: "A form the grammar has not", kind: "rewrite" })).toMatchObject({ outcome: "refused" })
  })

  test("scan triggers workspace scan command and remove deletes a skill cleanly", async () => {
    const { agent, world } = story(microscope)

    expect(await agent.call("/skills", "scan", {})).toMatchObject({ outcome: "written" })
    expect(world.commands().some(isScan)).toBe(true)

    await world.settle(isScan, {
      kind: "workspace-synced",
      project: "repo",
      skills: [{ slug: "files", title: "Files", path: "skills/files", files: [doc("SKILL.md", "# Files\n")] }],
    })
    expect(agent.sees("/skills/files")).toBeDefined()

    expect(await agent.call("/skills/files", "remove", { slug: "files" })).toMatchObject({ outcome: "written" })
    expect(agent.sees("/skills/files")).toBeUndefined()
  })

  test("refuses malformed JSON, invalid slugs, bad enum values, and unknown ids crisply", async () => {
    const { agent, person } = story(microscope)

    expect(await agent.call("/skills", "upsert", { spec: "{not-json" })).toMatchObject({ outcome: "refused" })
    expect(await agent.call("/skills", "upsert", { spec: JSON.stringify({ slug: "Bad_Slug!" }) })).toMatchObject({ outcome: "refused" })
    expect(
      await agent.call("/skills", "upsert", {
        spec: JSON.stringify({
          slug: "valid",
          framings: [{ name: "F", gate: "bogus" }],
        }),
      }),
    ).toMatchObject({ outcome: "refused" })
    expect(
      await agent.call("/skills", "upsert", {
        spec: JSON.stringify({
          slug: "valid",
          cues: [{ kind: "ignore", signal: "x" }],
        }),
      }),
    ).toMatchObject({ outcome: "refused" })

    expect(await agent.call("/skills", "upsert", { spec: cleanDraftSpec() })).toMatchObject({ outcome: "written" })

    expect(await person.call("/skills/promptware", "flag", { slug: "promptware", section: "framing", id: "missing-id" })).toMatchObject({
      outcome: "refused",
    })
    expect(await person.call("/skills/promptware", "resolve_wince", { slug: "promptware", id: 99 })).toMatchObject({ outcome: "refused" })
    expect(await person.call("/skills/promptware", "wince", { slug: "promptware", text: "   " })).toMatchObject({ outcome: "refused" })
    expect(await person.call("/skills", "log_wince", { slug: "Invalid Slug", text: "x" })).toMatchObject({ outcome: "refused" })
  })

  test("a skill whose folder is gone leaves the microscope, its winces kept on a draft, and a draft of the agent's stays", async () => {
    const { agent, person, world } = story(microscope)
    const disk = (slug: string) => ({ slug, title: slug, path: `.agents/skills/${slug}`, files: [doc("SKILL.md", `# ${slug}\n`)] })

    await world.send(isWatch, { kind: "workspace-synced", project: "p", skills: [disk("salience"), disk("winced"), disk("kept")] })
    expect(await person.call("/skills/winced", "wince", { slug: "winced", text: "too loud" })).toMatchObject({ outcome: "written" })
    expect(await agent.call("/skills", "upsert", { spec: cleanDraftSpec() })).toMatchObject({ outcome: "written" })

    await world.send(isWatch, { kind: "workspace-synced", project: "p", skills: [disk("kept")] })

    const root = agent.sees("/skills") as unknown as SkillsView

    expect(root.skills.map((s) => [s.slug, s.draft]).sort()).toEqual([["kept", false], ["promptware", true], ["winced", true]])
    expect(agent.sees("/skills/salience")).toBeUndefined()
    expect((agent.sees("/skills/winced") as unknown as SkillDetailView).winces.map((w) => w.text)).toEqual(["too loud"])
  })
})

describe("disk discovery", () => {
  test("parses frontmatter, deduplicates symlinks preferring .agents/skills, and reads SKILL.md + references/*.md", () => {
    const dir = mkdtempSync(join(tmpdir(), "salience-disk-"))

    try {
      mkdirSync(join(dir, "skills", "canvas", "references"), { recursive: true })
      mkdirSync(join(dir, ".agents", "skills"), { recursive: true })
      mkdirSync(join(dir, "skill"), { recursive: true })

      writeFileSync(
        join(dir, "skills", "canvas", "SKILL.md"),
        "---\nname: canvas\ndescription: \"Spatial boards.\"\n---\n\n# Canvas Board\n\n## Layout\nUse space.\n",
      )
      writeFileSync(join(dir, "skills", "canvas", "references", "b.md"), "# B\nline 2\n")
      writeFileSync(join(dir, "skills", "canvas", "references", "a.md"), "# A\n")
      symlinkSync(join(dir, "skills", "canvas"), join(dir, ".agents", "skills", "canvas"))
      writeFileSync(join(dir, "skill", "SKILL.md"), "---\nname: babavoss\n---\n# Babavoss\n")

      expect(parseFrontmatter("---\nname: canvas\ndescription: 'Spatial boards.'\n---\nbody")).toEqual({
        name: "canvas",
        description: "Spatial boards.",
      })

      const found = scanWorkspaceSkills(dir, join(dir, "no-home"))

      expect(found.map((s) => [s.slug, s.title, s.path])).toEqual([
        ["canvas", "Canvas Board", ".agents/skills/canvas"],
        ["babavoss", "Babavoss", "skill"],
      ])
      expect(found[0]!.files.map((f) => [f.file, f.lines])).toEqual([
        ["SKILL.md", 9],
        ["references/a.md", 1],
        ["references/b.md", 2],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("reads skills where the host discovers babas: the project's .claude/skills and home's, a project's name winning", () => {
    const dir = mkdtempSync(join(tmpdir(), "microscope-home-"))
    const project = join(dir, "project")
    const home = join(dir, "home")
    const skill = (at: string, name: string) => {
      mkdirSync(at, { recursive: true })
      writeFileSync(join(at, "SKILL.md"), `---\nname: ${name}\n---\n# ${at.split("/").slice(-3).join("/")}\n`)
    }

    try {
      skill(join(project, ".claude", "skills", "local"), "local")
      skill(join(project, ".agents", "skills", "shared"), "shared")
      skill(join(home, ".agents", "skills", "shared"), "shared")
      skill(join(home, ".agents", "skills", "agents-home"), "agents-home")
      skill(join(home, ".claude", "skills", "claude-home"), "claude-home")

      expect(scanWorkspaceSkills(project, home).map((s) => [s.slug, s.path])).toEqual([
        ["shared", ".agents/skills/shared"],
        ["local", ".claude/skills/local"],
        ["agents-home", "~/.agents/skills/agents-home"],
        ["claude-home", "~/.claude/skills/claude-home"],
        ["babavoss", expect.stringMatching(/skill$/)],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("a project with no root skill of its own is shown the package's, so the root's own text is never missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "salience-bare-"))

    try {
      const found = scanWorkspaceSkills(dir, join(dir, "no-home"))

      expect(found.map((s) => s.slug)).toEqual(["babavoss"])
      expect(found[0]!.path).toMatch(/skill$/)
      expect(found[0]!.files.map((f) => f.file)).toContain("SKILL.md")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe("zoom ladder", () => {
  const rootText = [
    "# Blast",
    "",
    "> **Change Mapper:** Trace entry points before reading file diffs.",
    "",
    "- **Writing a review:** → [references/review.md](references/review.md)",
    "- **Attend — Public exports:** Check every caller of changed exports.",
    "- **Mute — Formatting churn:** Ignore whitespace diffs.",
    "- ~~Read every diff line by line~~ → **Read down the reach map:** Start from package entries.",
    "- **Entry-level impact > File-by-file summary:**",
    "  - **Reject:** List every modified file alphabetically.",
    "  - **Prefer:** Group files under the entry they reach.",
    "",
    "Plain mechanics paragraph.",
  ].join("\n")
  const reviewText = ["# Review Walkthrough", "", "> Walk one boundary at a time.", "", "- **Attend — Breaking exports:** Any signature change."].join("\n")

  const synced = async () => {
    const actors = story(microscope)

    await actors.world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [{ slug: "blast", title: "Blast", path: ".agents/skills/blast", files: [doc("SKILL.md", rootText), doc("references/review.md", reviewText)] }],
    })

    return actors
  }

  type Lens = Record<string, unknown> & { at: string; up?: { at: string; title?: string } }

  test("the workspace line names a skill's standing posture and its gates, and nothing deeper", async () => {
    const { agent } = await synced()
    const root = agent.sees("/skills") as unknown as SkillsView

    expect(root.skills.map((s) => [s.slug, s.posture, s.gates])).toEqual([["blast", "Change Mapper", ["always", "reference"]]])
  })

  test("a framing's lens holds only its own primitives, each with the route one step in", async () => {
    const { agent } = await synced()
    const standing = agent.sees("/skills/blast/framings/change-mapper") as unknown as Lens & {
      framing: { name: string }
      cues: { id: string; at: string }[]
      leaps: { at: string }[]
      taste: { at: string }[]
    }

    expect(standing.up).toEqual({ at: "/skills/blast", title: "Blast" })
    expect(standing.framing.name).toBe("Change Mapper")
    expect(standing.cues.map((c) => [c.id, c.at])).toEqual([
      ["public-exports", "/skills/blast/cues/public-exports"],
      ["formatting-churn", "/skills/blast/cues/formatting-churn"],
    ])
    expect(standing.leaps.map((l) => l.at)).toEqual(["/skills/blast/leaps/read-down-the-reach-map"])
    expect(standing.taste.map((t) => t.at)).toEqual(["/skills/blast/taste/entry-level-impact-over-file-by-file-summary"])

    const gated = agent.sees("/skills/blast/framings/review-walkthrough") as unknown as { cues: { id: string }[]; leaps: unknown[] }

    expect(gated.cues.map((c) => c.id)).toEqual(["breaking-exports"])
    expect(gated.leaps).toEqual([])

    // No lens where the skill has no such framing, and none for the unscoped where nothing is unscoped.
    expect(agent.sees("/skills/blast/framings/nope")).toBeUndefined()
    expect(agent.sees("/skills/blast/framings/unscoped")).toBeUndefined()
    expect(agent.sees("/skills/nope/framings/change-mapper")).toBeUndefined()
  })

  test("a primitive stands alone under its framing, with its neighbours, its grounded line, and a flag that reaches the skill", async () => {
    const { agent, person } = await synced()
    const leap = agent.sees("/skills/blast/leaps/read-down-the-reach-map") as unknown as Lens & {
      kind: string
      leap: { naive: string; flagged: boolean }
      position: { n: number; of: number }
      previous?: { at: string; headline: string }
      next?: { at: string; headline: string }
      grounded?: { at: string }
    }

    expect(leap.up).toEqual({ at: "/skills/blast/framings/change-mapper", title: "Change Mapper" })
    expect(leap.kind).toBe("leap")
    expect(leap.leap.naive).toBe("Read every diff line by line")
    expect(leap.position).toEqual({ n: 3, of: 4 })
    expect(leap.previous).toEqual({ at: "/skills/blast/cues/formatting-churn", headline: "Formatting churn" })
    expect(leap.next).toEqual({ at: "/skills/blast/taste/entry-level-impact-over-file-by-file-summary", headline: "Entry-level impact > File-by-file summary" })
    expect(leap.grounded).toEqual({ at: "/skills/blast/source/SKILL/8" })

    const first = agent.sees("/skills/blast/cues/public-exports") as unknown as { position: { n: number; of: number }; previous?: unknown }

    expect(first.position).toEqual({ n: 1, of: 4 })
    expect(first.previous).toBeUndefined()

    // A leap is not a cue: the section is part of the address.
    expect(agent.sees("/skills/blast/cues/read-down-the-reach-map")).toBeUndefined()
    expect(agent.sees("/skills/blast/taste/nope")).toBeUndefined()

    // Flagged from its own lens, it is flagged at every magnification, and listed under Rethink.
    const flagged = await person.call("/skills/blast/leaps/read-down-the-reach-map", "flag", { slug: "blast", section: "leap", id: "read-down-the-reach-map" })

    expect(flagged).toMatchObject({ outcome: "written" })
    expect((agent.sees("/skills/blast") as unknown as SkillDetailView).leaps[0]?.flagged).toBe(true)

    const rethink = agent.sees("/skills/blast/rethink") as unknown as Lens & { flagged: { section: string; id: string; headline: string; at: string }[] }

    expect(rethink.up).toEqual({ at: "/skills/blast", title: "Blast" })
    expect(rethink.flagged).toEqual([
      { section: "leap", id: "read-down-the-reach-map", headline: "Read down the reach map", at: "/skills/blast/leaps/read-down-the-reach-map" },
    ])
  })

  test("rethink gathers what hurts: winces are logged and resolved there", async () => {
    const { agent, person } = await synced()

    const logged = await person.call("/skills/blast/rethink", "wince", { slug: "blast", text: "Skipped barrel re-exports", context: "Change Mapper" })

    expect(logged).toMatchObject({ outcome: "written" })

    const open = agent.sees("/skills/blast/rethink") as unknown as { winces: { id: number; text: string; resolvedBy: string }[]; diagnostics: unknown[] }

    expect(open.winces.map((w) => w.text)).toEqual(["Skipped barrel re-exports"])
    expect(open.diagnostics).toEqual([])
    expect(open.winces[0]?.resolvedBy).toBe("")

    const resolved = await person.call("/skills/blast/rethink", "resolve_wince", { slug: "blast", id: open.winces[0]!.id, by: "Attend — Barrel re-exports" })

    expect(resolved).toMatchObject({ outcome: "written" })

    const closed = agent.sees("/skills/blast/rethink") as unknown as { winces: { resolvedBy: string }[] }

    expect(closed.winces[0]?.resolvedBy).toBe("Attend — Barrel re-exports")
    expect(agent.sees("/skills/nope/rethink")).toBeUndefined()
  })

  test("the source is read whole by file or as one line in its context, and an anchored line leads back out to what it grounds", async () => {
    const { agent } = await synced()
    type File = Lens & { file: string; files: { at: string; file: string }[]; text: string; kinds: string[] }

    const file = agent.sees("/skills/blast/source/SKILL") as unknown as File

    expect(file.up).toEqual({ at: "/skills/blast", title: "Blast" })
    expect(file.file).toBe("SKILL.md")
    expect(file.text).toBe(rootText)
    expect(file.kinds[2]).toBe("framing")
    expect(file.files.map((f) => [f.at, f.file])).toEqual([
      ["/skills/blast/source/SKILL", "SKILL.md"],
      ["/skills/blast/source/review", "references/review.md"],
    ])

    const line = agent.sees("/skills/blast/source/SKILL/8") as unknown as Lens & { line: number; kind: string; text: string; context: { n: number }[] }

    expect(line.up).toEqual({ at: "/skills/blast/leaps/read-down-the-reach-map" })
    expect([line.line, line.kind]).toEqual([8, "leap"])
    expect(line.text).toContain("Read down the reach map")
    expect(line.context.map((row) => row.n)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12])

    // A line nothing is anchored at leads out to the skill; a framing's line to the framing.
    expect((agent.sees("/skills/blast/source/SKILL/13") as unknown as Lens).up).toEqual({ at: "/skills/blast", title: "Blast" })
    expect((agent.sees("/skills/blast/source/SKILL/3") as unknown as Lens).up).toEqual({ at: "/skills/blast/framings/change-mapper" })
    expect((agent.sees("/skills/blast/source/review/5") as unknown as Lens).up).toEqual({ at: "/skills/blast/cues/breaking-exports" })

    expect(agent.sees("/skills/blast/source/SKILL/0")).toBeUndefined()
    expect(agent.sees("/skills/blast/source/SKILL/14")).toBeUndefined()
    expect(agent.sees("/skills/blast/source/SKILL/x")).toBeUndefined()
    expect(agent.sees("/skills/blast/source/nope")).toBeUndefined()
  })

  test("a route parses to one lens and back, and a file has one segment for a key", () => {
    const lenses: [string, Zoom][] = [
      ["/skills", { kind: "workspace", level: 1 }],
      ["/skills/blast", { kind: "skill", level: 2, slug: "blast" }],
      ["/skills/blast/framings/change-mapper", { kind: "framing", level: 3, slug: "blast", framing: "change-mapper" }],
      ["/skills/blast/rethink", { kind: "rethink", level: 3, slug: "blast" }],
      ["/skills/blast/cues/public-exports", { kind: "primitive", level: 4, slug: "blast", section: "cue", id: "public-exports" }],
      ["/skills/blast/leaps/a", { kind: "primitive", level: 4, slug: "blast", section: "leap", id: "a" }],
      ["/skills/blast/taste/b", { kind: "primitive", level: 4, slug: "blast", section: "taste", id: "b" }],
      ["/skills/blast/source/SKILL", { kind: "source", level: 5, slug: "blast", doc: "SKILL" }],
      ["/skills/blast/source/review/5", { kind: "source", level: 5, slug: "blast", doc: "review", line: 5 }],
    ]

    for (const [route, zoom] of lenses) {
      expect(parseZoom(route)).toEqual(zoom)
      expect(pathOf(zoom)).toBe(route)
    }

    const shapeless = ["/nope", "/skills/blast/framings", "/skills/blast/rethink/x", "/skills/blast/source/SKILL/0", "/skills/blast/source/a/1/2"]

    for (const route of shapeless) {
      expect(parseZoom(route)).toBeUndefined()
    }

    expect(docKey("SKILL.md")).toBe("SKILL")
    expect(docKey("references/author.md")).toBe("author")
    expect(docKey("references/SKILL.md")).toBe("references-SKILL")
    expect(paths.source("blast", "references/review.md", 5)).toBe("/skills/blast/source/review/5")
  })

  test("the trail out of a lens passes one lens per level: a source line under its primitive, under its framing, under the skill", async () => {
    const { agent } = await synced()
    const skill = agent.sees("/skills/blast") as unknown as SkillDetailView
    const kinds = (route: string) => trailOf(parseZoom(route)!, skill).map(pathOf)

    expect(kinds("/skills/blast/source/SKILL/8")).toEqual([
      "/skills",
      "/skills/blast",
      "/skills/blast/framings/change-mapper",
      "/skills/blast/leaps/read-down-the-reach-map",
      "/skills/blast/source/SKILL/8",
    ])
    expect(kinds("/skills/blast/source/SKILL/13")).toEqual(["/skills", "/skills/blast", "/skills/blast/source/SKILL/13"])
    expect(kinds("/skills/blast/cues/breaking-exports")).toEqual([
      "/skills",
      "/skills/blast",
      "/skills/blast/framings/review-walkthrough",
      "/skills/blast/cues/breaking-exports",
    ])
    expect(kinds("/skills/blast/rethink")).toEqual(["/skills", "/skills/blast", "/skills/blast/rethink"])
  })

  test("snapLevel picks exact reachable levels and snaps across missing middle slots in drag direction", () => {
    const full = ["w", "s", "f", "p", "src"] as const
    const sparse = ["w", "s", undefined, undefined, "src"] as const

    expect(snapLevel(4, 2, full)).toBe(4)
    expect(snapLevel(3, 2, sparse)).toBe(2)
    expect(snapLevel(4, 2, sparse)).toBe(5)
    expect(snapLevel(3, 5, sparse)).toBe(2)
  })

  test("counts each framing's lens apart from sibling references and flags aperture-overload", async () => {
    const { agent, world } = story(microscope)
    const rootText = [
      "---",
      "name: contrast-demo",
      "---",
      "# Contrast Demo",
      "",
      "> **Focused Router:** Keep root surgical and gate situational depth.",
      "",
      "## Gate",
      "- **Lean mode** → [references/lean.md](references/lean.md)",
      "- **Flooded mode** → [references/flooded.md](references/flooded.md)",
      "- **Attend — Explicit situation triggers:** Route before loading deep guidance.",
      "- **Mute — Inline multi-mode branches:** Keep unchosen modes out of KV cache.",
      "- **Boundary:** Root routes; references carry situational cuts.",
    ].join("\n")

    const leanRef = [
      "# Lean Mode",
      "",
      "> **Sharp Lens:** Hold four cuts at peak contrast.",
      "",
      "- **Attend — Entry boundaries:** Start at exported seams.",
      "- **Mute — Speculative helpers:** Delete unused abstractions.",
      "- ~~Read alphabetically~~ → **Read by reach:** Cuts noise.",
    ].join("\n")

    const floodedRef = [
      "# Flooded Mode",
      "",
      "> **Wide Floodlight:** Foreground too many signals at once.",
      "",
      ...Array.from({ length: 7 }, (_, i) => `- **Attend — Signal ${i + 1}:** Everything shouts equally.`),
      "- **Mute — One token mute:** Still overloaded on Attend.",
    ].join("\n")

    const catalogRef = ["# Plain Catalog", "", ...Array.from({ length: 120 }, (_, i) => `plain lookup line ${i + 1}`)].join("\n")

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [
        {
          slug: "contrast-demo",
          title: "Contrast Demo",
          path: ".agents/skills/contrast-demo",
          files: [
            doc("SKILL.md", rootText),
            doc("references/catalog.md", catalogRef),
            doc("references/flooded.md", floodedRef),
            doc("references/lean.md", leanRef),
          ],
        },
      ],
    })

    const detail = agent.sees("/skills/contrast-demo") as unknown as SkillDetailView
    const lean = detail.framings.find((f) => f.id === "sharp-lens")!
    const flooded = detail.framings.find((f) => f.id === "wide-floodlight")!

    // An unrelated 120-line plain catalog sits beside them, yet Sharp Lens's window holds only SKILL.md and its own reference.
    expect(lean.metrics?.overloaded).toBe(false)
    expect(lean.metrics?.windowLines).toBeLessThan(120)

    // Wide Floodlight's 7 Attend signals trip aperture-overload.
    expect(flooded.metrics?.attend).toBe(7)
    expect(flooded.metrics?.overloaded).toBe(true)
    expect(detail.diagnostics.some((d) => d.code === "aperture-overload" && d.file === "references/flooded.md")).toBe(true)
  })

  test("groups Level 3 framing primitives by situational H2 moments, steps Level 4 in moment order, and flags dead syntax headings", async () => {
    const { agent, world } = story(microscope)
    const dirSkill = [
      "---",
      "name: direction-demo",
      "---",
      "# Direction Demo",
      "",
      "> **Compass Keeper:** Keep session intent legible in ten seconds.",
      "",
      "## When a bullet is marked off",
      "- **Attend — Any `off: true` constraint:** Stop code edits and reconcile in chat.",
      "- **Mute — Continuing in-flight edits:** Never build atop a rejected assumption.",
      "",
      "## When a reply pivots intent",
      "- **Attend — Goal shifts or constraint narrowings:** Rewrite `understand` before answering.",
      "- ~~Append delta bullets~~ → **Rewrite `understand` whole:** Stale assumptions vanish.",
      "- **Verbatim steering quotes > Editorial summaries:**",
      "  - **Reject:** Paraphrasing user intent.",
      "  - **Prefer:** Quoting the exact steering sentence.",
    ].join("\n")

    await world.send(isWatch, {
      kind: "workspace-synced",
      project: "babavoss",
      skills: [{ slug: "direction-demo", title: "Direction Demo", path: ".agents/skills/direction-demo", files: [doc("SKILL.md", dirSkill)] }],
    })

    const detail = agent.sees("/skills/direction-demo") as unknown as SkillDetailView

    expect(detail.diagnostics).toEqual([])
    expect(detail.situations.map((s) => [s.when, s.source?.line])).toEqual([
      ["When a bullet is marked off", 8],
      ["When a reply pivots intent", 12],
    ])
    expect(detail.cues.map((c) => c.situation)).toEqual([
      "When a bullet is marked off",
      "When a bullet is marked off",
      "When a reply pivots intent",
    ])
    expect(detail.leaps[0]?.situation).toBe("When a reply pivots intent")
    expect(detail.taste[0]?.situation).toBe("When a reply pivots intent")

    const lens = agent.sees("/skills/direction-demo/framings/compass-keeper") as unknown as {
      situations: { when: string; items: { kind: string; at: string }[] }[]
    }

    expect(lens.situations.map((s) => [s.when, s.items.map((i) => i.kind)])).toEqual([
      ["When a bullet is marked off", ["attend", "mute"]],
      ["When a reply pivots intent", ["attend", "leap", "taste"]],
    ])

    // Level 4 sibling sequence walks down the exact moment-grouped order shown at Level 3.
    const pivotCue = agent.sees("/skills/direction-demo/cues/goal-shifts-or-constraint-narrowings") as unknown as {
      position: { n: number; of: number }
      previous?: { at: string }
      next?: { at: string }
    }

    expect(pivotCue.position).toEqual({ n: 3, of: 5 })
    expect(pivotCue.previous?.at).toBe("/skills/direction-demo/cues/continuing-in-flight-edits")
    expect(pivotCue.next?.at).toBe("/skills/direction-demo/leaps/rewrite-understand-whole")

    // Source line of a situational H2 leads back out to its framing.
    const h2Line = agent.sees("/skills/direction-demo/source/SKILL/12") as unknown as { up?: { at: string } }

    expect(h2Line.up).toEqual({ at: "/skills/direction-demo/framings/compass-keeper" })
  })
})
