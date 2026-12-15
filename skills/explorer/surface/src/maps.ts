// A map: a change from a base to the working tree, read once and kept in memory. Touched: the files it edits, with their
// heat in lines, summed up the directory tree. Outside: the files that reach those by an import or by naming them in a
// quoted path (how a process is started), by distance. Entries: the package's own (`bin`, `exports`) it reaches. One
// signal rides along where the repository has specs to tell by: touched code that ships and no spec reaches. A map is
// also a story: its commits, newest first, what is not committed yet, and the whole range as one step. The views read
// it in three steps (the whole, a directory, a file), and the page reads one step's files and one file's diff whole.
import { added, lined, mapped, type Change, type Commit, type Noted } from "./git.ts"
import { entries, graph, isCode, isSpec, reach, reachersOf, ships, specsOf, type Entry, type Graph } from "./reach.ts"
import { WORKTREE, type Git } from "./repo.ts"
import type { Params, View } from "babavoss/core"

/** What one reading of the repository hands the model: the base, the patch to the working tree, the files and texts of the working tree. */
export type Read = {
  name: string
  asked: string
  base: string
  said: string
  tree: string
  patch: string
  files: { path: string; size: number }[]
  texts: Record<string, string>
  /** HEAD's commit and tree, the commits from the base to HEAD, and the patch from HEAD to the working tree where it is a step of its own. */
  tip: { commit: string; tree: string }
  commits: Commit[]
  wip: string
}
/** A map, as kept once read: the change, the size of each file, and the graph read backwards. */
export type Blast = {
  name: string
  /** The base as it was asked for: a branch, tag, commit or tree; empty for the branch the work leaves from. */
  asked: string
  base: string
  said: string
  tree: string
  t: number
  changes: Change[]
  sizes: Record<string, number>
  g: Graph
  entries: Entry[]
  /** Every file that reaches each touched file, at any distance, touched or not. */
  radius: Record<string, string[]>
  tip: { commit: string; tree: string }
  commits: Commit[]
  /** What is not committed, where the map has commits and the working tree differs from HEAD; else undefined. */
  wip?: Change[]
}
/** A step of a map's story: the whole range, what is not committed, or one commit; between two trees or commits ("" the working tree). */
export type Step = { id: string; kind: "all" | "wip" | "commit"; from: string; to: string; summary: string; body: string; t: number; files: number; plus: number; minus: number; changes?: Change[] }
type Row = { at: string; name: string; kind: "dir" | "file"; touched: number; plus: number; minus: number; outside: number; files: number }

/** How many rows a list of the map gives before it says how many more there are. */
const TOP = 6
/** How many of a file's specs it names, nearest first. */
const NEAREST = 3
/** git's empty tree: what a root commit's files are told against. */
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
/** How many step file lists and file diffs are kept, by the trees they are between. */
const KEPT = 64

/** A body's first paragraph, its hand-wrapped lines joined: what a commit says of why, in brief. */
const gist = (body: string) => (body.split(/\n\s*\n/)[0] ?? "").replace(/\s*\n\s*/g, " ").trim()
/** A commit or tree named by its full hash is named by its short one. */
export const short = (name: string) => (/^[0-9a-f]{40}$/.test(name) ? name.slice(0, 7) : name)
export const slugged = (base: string) =>
  short(base)
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, "-")
    .replace(/^-|-$/g, "") || "base"
const lines = (change: { plus: number; minus: number }) => change.plus + change.minus
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`
const ringed = (ring: number) => (ring === 0 ? "touched" : ring > 0 ? `reached at ${ring}` : "untouched")
export const named = (it: Blast) => short(it.asked || it.base)

/** Reads a map from the repository: the base resolved, the patch to the working tree, the texts of its code. */
export const readMap = (io: Git, name: string, asked: string): Read | string => {
  const base = asked || io.trunk()
  const found = io.based(base)

  if (!found) return `no base ${base}: git knows no branch, tag, commit or tree by that name`

  const files = io.files(WORKTREE)
  const texts = io.texts(
    WORKTREE,
    files.map((file) => file.path).filter((path) => isCode(path) || path === "package.json")
  )
  const at = io.based("HEAD")
  const tip = { commit: at?.commit ?? "", tree: at?.tree ?? "" }
  // The base as asked, not the merge base: what the trunk holds by a squash is told by the patch, against the trunk itself.
  const commits = found.commit && tip.commit && found.commit !== tip.commit ? io.commits(base, tip.commit) : []
  const wip = commits.length > 0 ? io.diff(tip.tree, WORKTREE) : ""

  return { name, asked, base, said: found.said, tree: found.tree, patch: io.diff(found.commit ?? found.tree, WORKTREE), files, texts, tip, commits, wip }
}

/** A reading made into a map: the patch into changes, the texts into the graph, the touched files into what reaches them. */
export const blasted = (read: Read, t: number): Blast => {
  const { files: changes } = mapped(read.patch)
  const all = new Set(read.files.map((file) => file.path))
  const own = entries(read.texts["package.json"] ?? "")
  const code = Object.fromEntries(Object.entries(read.texts).filter(([path]) => isCode(path)))
  const g = graph(code, all, own)
  const wip = read.commits.length > 0 && read.wip ? mapped(read.wip).files : []

  return {
    name: read.name,
    asked: read.asked,
    base: read.base,
    said: read.said,
    tree: read.tree,
    t,
    changes,
    sizes: Object.fromEntries(read.files.map((file) => [file.path, file.size])),
    g,
    entries: own,
    radius: Object.fromEntries(changes.map((change) => [change.path, [...reach([change.path], g).keys()]])),
    tip: read.tip,
    commits: read.commits,
    ...(wip.length > 0 && { wip }),
  }
}

const summed = (changes: Change[]) => ({ files: changes.length, plus: changes.reduce((sum, one) => sum + one.plus, 0), minus: changes.reduce((sum, one) => sum + one.minus, 0) })

/** A map's story: the whole range, what is not committed, then each commit, newest first. */
export const steps = (it: Blast): Step[] => [
  { id: "all", kind: "all", from: it.tree, to: WORKTREE, summary: "The whole change", body: "", t: it.t, ...summed(it.changes), changes: it.changes },
  ...(it.wip ? [{ id: "wip", kind: "wip" as const, from: it.tip.tree, to: WORKTREE, summary: "Not committed", body: "", t: it.t, ...summed(it.wip), changes: it.wip }] : []),
  ...it.commits.map((one) => ({ id: one.hash.slice(0, 7), kind: "commit" as const, from: one.parent || EMPTY, to: one.hash, summary: one.summary, body: one.body, t: one.t, files: one.files, plus: one.plus, minus: one.minus })),
]

/** The questions every view of a map asks of it, answered once. */
export const lens = (it: Blast) => {
  const touched = new Map(it.changes.map((change) => [change.path, change]))
  const far = reach(touched.keys(), it.g)
  const paths = [...new Set([...Object.keys(it.sizes), ...touched.keys()])].sort()
  const ring = (path: string) => (touched.has(path) ? 0 : (far.get(path) ?? -1))
  const radius = (path: string) => it.radius[path] ?? [...reach([path], it.g).keys()]
  /** Whether the repository has specs to tell by: without one, no touched file is said to be unreached by a spec. */
  const specced = Object.keys(it.sizes).some(isSpec)
  /** A file's reach in one meaning: every file that reaches it, and how many of those the change leaves alone. */
  const reaches = (path: string) => {
    const all = radius(path)

    return all.length ? `${plural(all.length, "file")}, ${all.filter((one) => !touched.has(one)).length} outside the change` : ""
  }
  /** Touched code that ships and that no spec reaches, by an import or a quoted path. */
  const unspecced = specced ? it.changes.filter((change) => change.status !== "deleted" && ships(change.path) && !radius(change.path).some(isSpec)).map((change) => change.path) : []
  /** The entries a file reaches, nearest first: its own file at 0, else at the distance it reaches theirs. */
  const entered = (path: string) => {
    const from = reach([path], it.g)

    return it.entries.flatMap((e) => (e.file === path ? [{ name: e.name, at: 0 }] : from.has(e.file) ? [{ name: e.name, at: from.get(e.file)! }] : [])).sort((a, b) => a.at - b.at)
  }
  /** Why a touched file is read where it is, in a few words: its lines, its reach, the entries it reaches. */
  const why = (change: Change) => {
    const told = reaches(change.path)
    const open = entered(change.path)
    const near = open[0] && (open[0].at ? `${open[0].name} at ${open[0].at}` : open[0].name)

    return [`+${change.plus} −${change.minus}`, told && `reaches ${told}`, near && (open.length > 1 ? `${open.length} entries, nearest ${near}` : `entry ${near}`)].filter(Boolean).join(" · ")
  }
  /** The rows under a directory, `""` the root: each child summed over the files below it. */
  const children = (dir: string): Row[] => {
    const prefix = dir ? `${dir}/` : ""
    const rows = new Map<string, Row>()

    for (const path of paths) {
      if (!path.startsWith(prefix)) continue

      const rest = path.slice(prefix.length)
      const name = rest.split("/")[0]!
      const kind = rest.includes("/") ? "dir" : "file"
      const row = rows.get(name) ?? { at: `/maps/${it.name}/${prefix}${name}`, name, kind, touched: 0, plus: 0, minus: 0, outside: 0, files: 0 }
      const change = touched.get(path)

      row.files += 1
      if (change) {
        row.touched += 1
        row.plus += change.plus
        row.minus += change.minus
      } else if (far.has(path)) row.outside += 1
      rows.set(name, row)
    }

    return [...rows.values()].sort((a, b) => lines(b) - lines(a) || b.touched - a.touched || b.outside - a.outside || a.name.localeCompare(b.name))
  }
  // Where to read first is where the change lives: its lines lead, and its reach lifts a file by a logarithm, so a small
  // edit to a file most of the tree imports never outranks a large new one. Only code ranks; specs, support and deleted files last.
  const mass = (change: Change) => lines(change) * (1 + Math.log10(1 + radius(change.path).length))
  const last = (change: Change) => Number(!ships(change.path) || change.status === "deleted")
  const first = it.changes.filter((change) => isCode(change.path)).sort((a, b) => last(a) - last(b) || mass(b) - mass(a) || a.path.localeCompare(b.path))

  return { touched, far, paths, ring, reaches, unspecced, entered, why, children, first }
}

export const totals = (it: Blast, l: ReturnType<typeof lens>) => ({
  files: it.changes.length,
  plus: it.changes.reduce((sum, change) => sum + change.plus, 0),
  minus: it.changes.reduce((sum, change) => sum + change.minus, 0),
  outside: l.far.size,
  entries: it.entries.filter((e) => l.ring(e.file) >= 0).length,
  ...(l.unspecced.length > 0 && { unspecced: l.unspecced.length }),
})

/** A map in one line, as the overview says it. */
export const oneLine = (it: Blast) => {
  const l = lens(it)
  const sum = totals(it, l)

  return sum.files
    ? `${plural(sum.files, "file")} +${sum.plus} −${sum.minus} from ${named(it)}${sum.outside ? `, reaching ${sum.outside} more` : ""}${it.commits.length ? `, ${plural(it.commits.length, "commit")}` : ""}`
    : `nothing changed from ${named(it)}`
}

/** Who reaches a file or a directory, with no change needed: how many at each distance, those that reach it directly, and the entries reached. */
export const reachOf = (it: Blast, path: string) => {
  const inside = it.sizes[path] !== undefined ? [path] : Object.keys(it.sizes).filter((one) => one.startsWith(`${path}/`))
  const from = reach(inside, it.g)
  const rings = [...from].reduce<Record<number, string[]>>((all, [file, d]) => ({ ...all, [d]: [...(all[d] ?? []), file] }), {})
  const entered = it.entries.flatMap((e) => (inside.includes(e.file) ? [{ name: e.name, at: 0 }] : from.has(e.file) ? [{ name: e.name, at: from.get(e.file)! }] : [])).sort((a, b) => a.at - b.at)

  const counted = Object.entries(rings).sort((a, b) => Number(a[0]) - Number(b[0]))

  return {
    path,
    files: from.size,
    rings: counted.map(([d, files]) => `${files.length} at ${d}`).join(", "),
    nearest: (rings[1] ?? []).sort().slice(0, 6),
    entries: entered.map((e) => (e.at ? `${e.name} at ${e.at}` : e.name)),
  }
}

/** The whole map: totals, the rings, where to read first, the signal, and the top of the tree by heat. */
export const whole = (it: Blast, reading: boolean, why: (one: Commit) => string): View => {
  const l = lens(it)
  const outside = [...l.far.values()].reduce<Record<number, number>>((count, d) => ({ ...count, [d]: (count[d] ?? 0) + 1 }), {})
  const rows = l.children("")

  return {
    title: `Map from ${named(it)}`,
    standing: reading ? "reading" : "read",
    base: named(it),
    said: it.said,
    read: new Date(it.t).toISOString(),
    ...totals(it, l),
    rings: { touched: it.changes.length, outside: Object.entries(outside).map(([distance, files]) => ({ distance: Number(distance), files })) },
    entries: { reached: it.entries.filter((e) => l.ring(e.file) >= 0).map((e) => ({ name: e.name, file: e.file, at: l.ring(e.file) })), of: it.entries.length },
    commits: it.commits.map((one) => ({ hash: one.hash.slice(0, 7), summary: one.summary, why: why(one), when: new Date(one.t).toISOString(), files: one.files, plus: one.plus, minus: one.minus })),
    ...(it.wip && { uncommitted: summed(it.wip) }),
    first: l.first.slice(0, TOP).map((change) => ({ at: `/maps/${it.name}/${change.path}`, path: change.path, why: l.why(change) })),
    ...(l.unspecced.length > 0 && { unspecced: l.unspecced }),
    dirs: rows.filter((row) => row.touched || row.outside).slice(0, TOP * 2),
  }
}

/** A directory of a map, or one of its files. */
const inside = (it: Blast, path: string): View | undefined => {
  const l = lens(it)
  const change = l.touched.get(path)

  if (change || it.sizes[path] !== undefined) {
    const ring = l.ring(path)
    const specs = specsOf(path, it.g)
    const told = l.reaches(path)

    return {
      path,
      kind: "file",
      status: change?.status ?? "unchanged",
      ring: ringed(ring),
      plus: change?.plus ?? 0,
      minus: change?.minus ?? 0,
      size: it.sizes[path] ?? 0,
      ...(change && { why: l.why(change) }),
      ...(told && { reaches: told }),
      // How the change gets here: the touched files this one reaches, for a file the change only reaches.
      ...(ring > 0 && { through: it.changes.filter((one) => it.radius[one.path]!.includes(path)).map((one) => one.path) }),
      reachedBy: reachersOf(path, it.g).map((one) => ({ path: one.path, by: one.by, ring: ringed(l.ring(one.path)) })),
      specs: { count: specs.length, nearest: specs.slice(0, NEAREST) },
      entries: l.entered(path),
      hunks: change?.hunks.map((hunk) => ({ line: hunk.line, context: hunk.context, lines: hunk.lines })) ?? [],
      ...(change && { hunked: { at: `/maps/${it.name}/${path}/~diff` } }),
    }
  }

  const rows = l.children(path)

  if (rows.length === 0) return undefined

  return {
    path,
    kind: "dir",
    touched: rows.reduce((sum, row) => sum + row.touched, 0),
    plus: rows.reduce((sum, row) => sum + row.plus, 0),
    minus: rows.reduce((sum, row) => sum + row.minus, 0),
    outside: rows.reduce((sum, row) => sum + row.outside, 0),
    children: rows.filter((row) => row.touched || row.outside),
    untouched: rows.filter((row) => !row.touched && !row.outside).map((row) => row.name),
  }
}

/** A hunk's text with each line's number in the file now; a removed line has none. The number is said, so nobody counts it from the hunk's start. */
export const numbered = (hunk: { line: number; text: string }) => {
  const rows = hunk.text.split("\n").slice(0, -1)
  const width = String(hunk.line + rows.length).length
  let at = hunk.line

  return rows.map((row) => `${(row.startsWith("-") ? "" : String(at++)).padStart(width)} ${row}\n`).join("")
}

/** A touched file's hunks as the map read them, numbered; a hunk past the bound says how much of it is shown. */
const hunked = (change: Change): View => ({
  path: change.path,
  hunks: change.hunks.map((hunk) => {
    const shown = hunk.text.split("\n").length - 1

    return { line: hunk.line, context: hunk.context, lines: hunk.lines, ...(shown < hunk.body && { cut: `${shown} of ${hunk.body} lines` }), text: numbered(hunk) }
  }),
})

/** The path a deep route names, its segments joined. */
export const pathOf = (params: Params, from = 0) =>
  Object.keys(params)
    .filter((key) => /^p\d+$/.test(key))
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))
    .slice(from)
    .map((key) => decodeURIComponent(params[key]!))
    .join("/")

/** A map's reading below its whole: a directory, a file, or a file's hunks (`PATH/~diff`). */
export const deep = (it: Blast, path: string): View | undefined => {
  const file = path.endsWith("/~diff") ? path.slice(0, -"/~diff".length) : ""
  const change = file && it.changes.find((one) => one.path === file)

  if (file) return change ? hunked(change) : undefined

  return inside(it, path)
}

/** What the page reads of a map beyond its views, from git when asked, and kept: its story, a step's files, a file's diff, a file followed. */
export const pages = (io: Git) => {
  const kept = new Map<string, unknown>()
  const once = <T>(key: string, make: () => T): T => {
    if (kept.has(key)) return kept.get(key) as T

    const made = make()

    kept.set(key, made)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!)

    return made
  }
  // The working tree moves: what is read of it is kept by the reading of the map it belongs to.
  const keyOf = (it: Blast, step: Step) => `${step.from} ${step.to || `worktree@${it.t}`}`
  const changesOf = (it: Blast, step: Step) => step.changes ?? once(`files ${keyOf(it, step)}`, () => mapped(io.diff(step.from, step.to)).files)
  /** What a step adds to the changelog: the newest version it gives a section, read. */
  const notedOf = (it: Blast, from: string, to: string): Noted | undefined =>
    once(`noted ${from} ${to || `worktree@${it.t}`}`, () => added(io.texts(from, ["CHANGELOG.md"])["CHANGELOG.md"] ?? "", io.texts(to, ["CHANGELOG.md"])["CHANGELOG.md"] ?? "") ?? null) ??
    undefined
  const whyOf = (it: Blast) => (one: Commit) => gist(one.body) || notedOf(it, one.parent || EMPTY, one.hash)?.headline || "no why written"
  /** One file through a map's story, in its order: each step that touches it, under the name it has there. */
  const followed = (it: Blast, path: string) => {
    let name = path
    const out: { step: string; path: string }[] = []

    for (const step of steps(it)) {
      const change = changesOf(it, step).find((one) => one.path === (step.kind === "commit" ? name : path))

      if (!change) continue
      out.push({ step: step.id, path: change.path })
      if (step.kind === "commit" && change.from) name = change.from
    }

    return out
  }
  /** Where a file the whole change adds was in fact moved from, by a rename any commit of the range made, at its oldest name. */
  const movedFrom = (it: Blast, path: string) => {
    let name = path

    for (const step of steps(it).filter((one) => one.kind === "commit")) {
      const change = changesOf(it, step).find((one) => one.path === name)

      if (change?.from) name = change.from
    }

    return name === path ? undefined : name
  }

  return {
    whyOf,
    story: (it: Blast) => {
      const l = lens(it)

      return {
        name: it.name,
        base: named(it),
        said: it.said,
        // Where the whole change and what is not committed open: the first of the files to read first.
        first: l.first.slice(0, NEAREST).map((change) => change.path),
        steps: steps(it).map(({ from, to, changes: _, ...step }) => {
          // The whole change of a map with commits is told by its steps: one section would say only the newest of them.
          const noted = step.body || (step.kind === "all" && it.commits.length) ? undefined : notedOf(it, from, to)

          return { ...step, ...(noted && { noted }) }
        }),
      }
    },
    files: (it: Blast, id: string) => {
      const step = steps(it).find((one) => one.id === id)

      if (!step) return undefined

      return {
        step: step.id,
        files: changesOf(it, step).map((one) => {
          // The whole change tells a file a commit moved as moved, though git, from base to head, no longer sees the rename.
          const moved = step.kind === "all" && one.status === "added" ? movedFrom(it, one.path) : undefined

          return { path: one.path, ...(one.from && { from: one.from }), ...(moved && { moved }), status: one.status, plus: one.plus, minus: one.minus }
        }),
      }
    },
    /** One file's diff in a step, whole: its lines, and its text on each side for the page to colour. */
    diff: (it: Blast, id: string, path: string): View | undefined => {
      const step = steps(it).find((one) => one.id === id)
      const change = step && changesOf(it, step).find((one) => one.path === path)

      if (!step || !change) return undefined

      return once(`diff ${keyOf(it, step)} ${path}`, () => {
        const was = change.from ?? path

        return {
          path,
          step: step.id,
          status: change.status,
          plus: change.plus,
          minus: change.minus,
          lines: lined(io.diff(step.from, step.to, change.from ? [change.from, path] : [path])),
          before: change.status === "added" ? "" : (io.texts(step.from, [was])[was] ?? ""),
          after: change.status === "deleted" ? "" : (io.texts(step.to, [path])[path] ?? ""),
        }
      })
    },
    follow: (it: Blast, path: string) => ({ path, steps: followed(it, path) }),
  }
}
