// A change as git prints it, read: the files a patch touches with their hunks, a log's commits, one file's diff as
// numbered lines. Pure: repo.ts runs git and hands the text here.
/** A hunk: where it starts, its context, its text (cut past a bound), its changed lines and all its lines, counted whole. */
export type Hunk = { line: number; context: string; text: string; lines: number; body: number }
/** A file a change touches; `from` is its path before, where it was renamed. */
export type Change = { path: string; from?: string; status: "added" | "modified" | "deleted" | "renamed"; plus: number; minus: number; hunks: Hunk[] }
/** A commit of a range: its hash and first parent (empty for a root commit), when, its summary line and body, and its weight. */
export type Commit = { hash: string; parent: string; t: number; summary: string; body: string; files: number; plus: number; minus: number }
/** A line of one file's diff: a hunk's head (`@`, its context in `t`), or a line kept, added or removed, with its number on each side (0 where it has none). */
export type Line = { k: "@" | " " | "+" | "-"; a: number; b: number; t: string }

/** A hunk's text is kept to this many characters: the map shows where a change is, the diff itself is git's to show. */
const MAX_HUNK = 6000

/** The files and hunks of a unified diff, as `git diff -M` prints it. */
export const mapped = (patch: string): { files: Change[] } => {
  const files: Change[] = []
  let file: Change | undefined
  let hunk: Hunk | undefined
  let at = 0

  for (const line of patch.split("\n")) {
    const opened = /^diff --git a\/(.+) b\/(.+)$/.exec(line)
    const headed = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line)

    if (opened) {
      file = { path: opened[2]!, status: "modified", plus: 0, minus: 0, hunks: [] }
      hunk = undefined
      files.push(file)
    } else if (!file) {
      continue
    } else if (headed) {
      at = Number(headed[1])
      hunk = { line: at, context: headed[2] ?? "", text: "", lines: 0, body: 0 }
      file.hunks.push(hunk)
    } else if (!hunk) {
      if (line.startsWith("new file mode")) file.status = "added"
      if (line.startsWith("deleted file mode")) file.status = "deleted"
      if (line.startsWith("rename from ")) {
        file.status = "renamed"
        file.from = line.slice("rename from ".length)
      }
    } else if (line.startsWith("+")) {
      file.plus += 1
      hunk.lines += 1
      hunk.body += 1
      at += 1
      if (hunk.text.length < MAX_HUNK) hunk.text += `${line}\n`
    } else if (line.startsWith("-")) {
      file.minus += 1
      hunk.lines += 1
      hunk.body += 1
      if (hunk.text.length < MAX_HUNK) hunk.text += `${line}\n`
    } else if (line.startsWith(" ")) {
      hunk.body += 1
      at += 1
      if (hunk.text.length < MAX_HUNK) hunk.text += `${line}\n`
    }
  }

  return { files }
}

/** The format `git log --shortstat` is asked to print commits in, for `logged`. */
export const LOG_FORMAT = "%x1e%H%x1f%P%x1f%ct%x1f%s%x1f%b%x1f"
/** The commits of `git log --shortstat --format=LOG_FORMAT`, in the order git printed them. */
export const logged = (text: string): Commit[] =>
  text
    .split("\x1e")
    .filter((record) => record.trim())
    .map((record) => {
      const [hash = "", parents = "", t = "0", summary = "", body = "", stat = ""] = record.split("\x1f")
      const count = (word: RegExp) => Number(word.exec(stat)?.[1] ?? 0)

      return {
        hash: hash.trim(),
        parent: parents.split(" ")[0] ?? "",
        t: Number(t) * 1000,
        summary,
        body: body.trim(),
        files: count(/(\d+) files? changed/),
        plus: count(/(\d+) insertions?/),
        minus: count(/(\d+) deletions?/),
      }
    })

/** One file's unified diff as lines, whole: each hunk's head, then its lines with their numbers on both sides. */
export const lined = (patch: string): Line[] => {
  const out: Line[] = []
  let a = 0
  let b = 0
  let open = false

  for (const line of patch.split("\n")) {
    const headed = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line)

    if (headed) {
      a = Number(headed[1])
      b = Number(headed[2])
      open = true
      out.push({ k: "@", a, b, t: headed[3] ?? "" })
    } else if (line.startsWith("diff --git")) open = false
    else if (!open) continue
    else if (line.startsWith("+")) out.push({ k: "+", a: 0, b: b++, t: line.slice(1) })
    else if (line.startsWith("-")) out.push({ k: "-", a: a++, b: 0, t: line.slice(1) })
    else if (line.startsWith(" ")) out.push({ k: " ", a: a++, b: b++, t: line.slice(1) })
  }

  return out
}
