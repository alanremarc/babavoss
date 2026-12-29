// What a skill-writer's view holds: the one shape its program makes, and its text and its screen both read

import type { Block } from "./grammar.ts"

export const ROOT_FILE = "SKILL.md"

/** Structured files are written in Salience GFM. A freeform file is anything else, and only a structured one leads to it. */
export type Shape = "structured" | "freeform"

export interface FileFact {
  /** Relative to the skill's folder. */
  readonly path: string
  readonly shape: Shape
  /** The structured lines that lead here, and what they say about when. Empty for SKILL.md, and for a file nothing leads to. */
  readonly from: readonly { readonly file: string; readonly line: number; readonly when: string }[]
  /** Only for Markdown. */
  readonly lines?: number
}

/** Something in the files that keeps them from working as meant. */
export interface Check {
  readonly file: string
  readonly line?: number
  readonly text: string
}

export interface CaseFact {
  readonly id: string
  /** A request in the person's words. */
  readonly ask: string
  /** Whether the skill should start on it. */
  readonly fires: boolean
}

export interface NoteFact {
  readonly id: string
  readonly text: string
}

export interface ProposalFact {
  readonly id: string
  readonly file: string
  readonly why: string
  readonly note?: string
  readonly does: "edit" | "create" | "delete"
  /** Whether the file still holds the text the proposal changes. */
  readonly fits: boolean
  /** Where the change begins, and the whole lines it takes out and puts in. */
  readonly line: number
  readonly removed: string
  readonly added: string
}

export interface OpenFile {
  readonly path: string
  readonly shape: Shape
  /** Set for a structured file. */
  readonly blocks?: readonly Block[]
  /** Set for a freeform file. */
  readonly text?: string
  /** Set when there is no such file, or it cannot be read. */
  readonly missing?: string
}

export interface SkillFacts {
  /** The skill's folder in the workdir. Empty until somebody says it. */
  readonly folder: string
  readonly name: string
  /** When an agent should load the skill, from the top of SKILL.md. */
  readonly description: string
  readonly files: readonly FileFact[]
  readonly checks: readonly Check[]
  readonly cases: readonly CaseFact[]
  readonly notes: readonly NoteFact[]
  readonly proposals: readonly ProposalFact[]
  readonly declined: readonly {
    readonly id: string
    readonly file: string
    readonly why: string
    readonly because: string
  }[]
  /** The file that a route `/file/<path>` is about. */
  readonly open?: OpenFile
  /** Set when the folder cannot be read at all. */
  readonly trouble?: string
}

export const skillFacts = (facts: Readonly<Record<string, unknown>>): SkillFacts => facts as unknown as SkillFacts

export const routeOf = (path: string): string => `/file/${path}`

/** How a file is reached by whoever loads the skill. */
export const reachOf = (file: FileFact): "always" | "led" | "lost" =>
  file.path === ROOT_FILE ? "always" : file.from.length > 0 ? "led" : "lost"
