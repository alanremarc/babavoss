// The views the page reads, as the baba draws them: the overview, the tree a directory at a time and the names found, a file, the journal and an
// exploration, the strokes and a stroke. The baba's own views are untyped; these name what the page relies on, and
// take every word the baba decides (a piece's status, a stroke's state, a change's status) from its own types.
import type { FileView } from "../src/disk.ts"
import type { Change } from "../src/git.ts"
import type { StrokeState } from "../src/journal.ts"
import type { Status } from "../src/pieces.ts"
import type { TabView } from "./tab-bar.tsx"

export type { Status, StrokeState }
export type Changed = { status?: Change["status"]; plus: number; minus: number; files?: number }
export type Entry = { name: string; path: string; kind: "dir" | "file"; symlink?: true; changed?: Changed; kept?: number; planned?: true }
export type Dir = { path: string; error?: string; entries: Entry[]; stirred: number }
export type Found = { query: string; hits: string[]; capped: boolean }
export type Pointed = { n: number; at?: string; path?: string; dir?: true; query?: string }
export type StrokeRow = { at: string; n: number; title: string; state: StrokeState; touched: string }
export type Now = { at: string; n: number; question: string; open: boolean; pieces: number; traced: number }
export type Reached = { path: string; files: number; rings: string; nearest: string[]; entries: string[] }

export type Overview = {
  now: Now | string
  journal: { at: string; explorations: number; open: number }
  strokes: StrokeRow[]
  settled?: string
  change: { at: string; said: string } | string
  found?: { query: string; hits: string[]; more: number; capped: boolean }
  reached?: Reached
  tabs: TabView[]
  pointed?: Pointed
  project: string
}

export type PieceRow = { k: number; piece: string; why: string; status: Status; now?: string; at: string; n: number }
export type OpenView = {
  path: string
  change: { status: string; plus: number; minus: number; at: string } | "unchanged"
  pieces: (PieceRow & { lines: string; question: string })[]
  reach?: Reached
  file: FileView
}

export type JournalView = { explorations: { at: string; n: number; question: string; open: boolean; pieces: number; stands?: string }[] }
export type ExplorationView = { title: string; n: number; open: boolean; current: boolean; answered: string; pieces: PieceRow[]; trace: string[]; dropped?: string; asked: string }
export type StrokesView = Record<StrokeState, StrokeRow[]>
export type StrokeView = { title: string; n: number; state: StrokeRow["state"]; why: string; touched: string; paths: { path: string; at: string; touched: string }[]; laid: string }
