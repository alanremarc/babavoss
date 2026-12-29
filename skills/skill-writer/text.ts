// A skill-writer's view told in words for an agent: how the skill's files hang together, what waits, and what to fix

import { reachOf, ROOT_FILE } from "./facts.ts"
import type { FileFact, ProposalFact, SkillFacts } from "./facts.ts"
import type { Block } from "./grammar.ts"

const HOW = [
  "You and the person keep one skill good here. Its text is in its files, which you read and write with your own tools.",
  "- In a skill nobody uses yet, write the files yourself. In one that is in use, propose each change and let the person decide.",
  "- When the skill failed or confused somebody, or a question is the person's to answer, keep a note first. A proposal that answers it names it with note=, and settles it. Drop a note yourself once the files answer it.",
].join("\n")

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`

export function tellSkill(facts: SkillFacts): TextPart[] {
  if (!facts.folder) {
    return [
      {
        key: "skill",
        text: "This session has no skill yet. Agree with the person on its name, then say where it lives.",
        actions: ["folder"],
      },
      { key: "how", text: HOW },
      ...casesPart(facts),
      ...notesPart(facts),
    ]
  }
  if (facts.open) {
    return tellFile(facts)
  }
  const waiting = facts.proposals.length

  return [
    {
      key: "skill",
      text: facts.trouble
        ? `${facts.folder} cannot be read: ${facts.trouble}`
        : facts.files.length === 0
          ? `${facts.folder} has no files yet. Begin with ${ROOT_FILE}.`
          : `${facts.folder}${waiting ? `, ${plural(waiting, "proposal")} waiting for the person` : ""}\nIts description: ${facts.description || "none"}`,
      actions: ["folder"],
    },
    { key: "how", text: HOW },
    ...facts.files.map((file) => ({ key: `file ${file.path}`, text: aboutFile(file) })),
    ...checksPart(facts, facts.checks),
    ...casesPart(facts),
    ...notesPart(facts),
    ...proposalParts(facts.proposals),
    ...declinedPart(facts),
  ]
}

function aboutFile(file: FileFact): string {
  const size = file.lines ? `, ${plural(file.lines, "line")}` : ""
  const reach =
    reachOf(file) === "always"
      ? "always read"
      : reachOf(file) === "lost"
        ? "nothing leads to it"
        : file.from
            .map(({ file: from, line, when }) => `opened from ${from}:${line}${when ? ` "${when}"` : ""}`)
            .join(", ")

  return `${file.path}  ${file.shape}${size}, ${reach}`
}

/** One file: where it stands, its outline, and what is said about it. Its text is on disk. */
function tellFile(facts: SkillFacts): TextPart[] {
  const open = facts.open!
  const file = facts.files.find((one) => one.path === open.path)

  if (!file || open.missing) {
    return [{ key: "missing", text: `${open.missing}. The files of the skill are at /` }]
  }

  return [
    { key: `file ${file.path}`, text: `${aboutFile(file)}\nRead it at ${facts.folder}/${file.path}` },
    ...(open.blocks ? [{ key: "outline", text: outlineOf(open.blocks) }] : []),
    ...checksPart(
      facts,
      facts.checks.filter((check) => check.file === file.path)
    ),
    ...proposalParts(facts.proposals.filter((one) => one.file === file.path)),
  ]
}

const LABELS: Readonly<Record<Block["kind"], string>> = {
  framing: "Stance",
  when: "",
  attend: "Attend",
  mute: "Mute",
  leap: "Leap",
  taste: "Taste",
  open: "Open",
  boundary: "Boundary",
  text: "Text",
}

function outlineOf(blocks: readonly Block[]): string {
  const headOf = (block: Block): string => {
    switch (block.kind) {
      case "framing":
      case "attend":
      case "mute":
        return block.name
      case "leap":
        return `not "${block.from}", but "${block.to}"`
      case "taste":
        return `${block.winner} > ${block.loser}`
      case "open":
        return `${block.when} → ${block.target}`
      case "text":
        return plural(block.end - block.line + 1, "plain line")
      default:
        return block.text
    }
  }

  return blocks
    .map(
      (block) =>
        `${String(block.line).padStart(3)} ${block.kind === "when" ? block.text : `  ${LABELS[block.kind]}: ${headOf(block)}`}`
    )
    .join("\n")
}

function checksPart(facts: SkillFacts, checks: SkillFacts["checks"]): TextPart[] {
  return checks.length > 0
    ? [
        {
          key: "checks",
          text: `To fix:\n${checks.map((check) => `- ${check.file}${check.line ? `:${check.line}` : ""} ${check.text}`).join("\n")}`,
        },
      ]
    : facts.files.length > 0
      ? [
          {
            key: "checks",
            text: "The checks find nothing to fix. They read the form of the lines and not whether they are right.",
          },
        ]
      : []
}

function casesPart({ cases }: SkillFacts): TextPart[] {
  const lines = cases.map((one) => `- ${one.id} "${one.ask}" ${one.fires ? "starts it" : "does not start it"}`)

  return [
    {
      key: "cases",
      text:
        lines.length > 0
          ? `Requests to hold the description against:\n${lines.join("\n")}`
          : "No request is kept yet that should start the skill, or should not.",
      actions: ["case"],
    },
  ]
}

function notesPart({ notes, proposals }: SkillFacts): TextPart[] {
  const lines = notes.map((note) => {
    const answers = proposals.filter((one) => one.note === note.id).map((one) => one.id)

    return `- ${note.id} ${note.text}${answers.length > 0 ? ` (answered by ${answers.join(", ")})` : ""}`
  })

  return [
    {
      key: "notes",
      text: lines.length > 0 ? `Notes on what went wrong or is open:\n${lines.join("\n")}` : "No note is open.",
      actions: ["note", "drop"],
    },
  ]
}

function proposalParts(proposals: readonly ProposalFact[]): TextPart[] {
  const quoted = (text: string, mark: string): string[] =>
    text ? text.split("\n").map((line) => `   ${mark} ${line}`) : []

  return [
    {
      key: "propose",
      text: proposals.length > 0 ? "Proposals the person has not decided on:" : "No proposal waits.",
      actions: ["propose"],
    },
    ...proposals.map((one) => ({
      key: `proposal ${one.id}`,
      text: [
        `${one.id} ${one.does === "edit" ? `${one.file}:${one.line}` : `${one.does} ${one.file}`}: ${one.why}${one.note ? ` (for ${one.note})` : ""}`,
        ...(one.fits ? [] : ["   The file has changed since, so it no longer fits. Drop it and propose it again."]),
        ...quoted(one.removed, "-"),
        ...quoted(one.added, "+"),
      ].join("\n"),
    })),
    ...(proposals.length > 0
      ? [{ key: "decide", text: "Once the person has said so:", actions: ["accept", "decline"] }]
      : []),
  ]
}

function declinedPart({ declined }: SkillFacts): TextPart[] {
  return declined.length > 0
    ? [
        {
          key: "declined",
          text: `The person turned down, so do not propose it again:\n${declined.map((one) => `- ${one.id} ${one.file}: ${one.why}${one.because ? ` (${one.because})` : ""}`).join("\n")}`,
        },
      ]
    : []
}
