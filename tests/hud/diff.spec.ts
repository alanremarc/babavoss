// A unified diff becomes numbered lines of both sides.
import { expect, test } from "bun:test"
import { diffLines } from "../../hud/core/diff.ts"

test("numbers follow each side through a hunk", () => {
  const text = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -4,3 +4,3 @@ function cut() {
 one
-two
+--three
 four
\\ No newline at end of file
@@ -20 +20,2 @@
-old
+new
+next
`
  expect(diffLines(text)).toEqual([
    { kind: "hunk", text: "function cut() {", gap: [1, 3] },
    { kind: "same", before: 4, after: 4, text: "one" },
    { kind: "removed", before: 5, text: "two" },
    { kind: "added", after: 5, text: "--three" },
    { kind: "same", before: 6, after: 6, text: "four" },
    { kind: "hunk", text: "", gap: [7, 19] },
    { kind: "removed", before: 20, text: "old" },
    { kind: "added", after: 20, text: "new" },
    { kind: "added", after: 21, text: "next" },
  ])
  expect(diffLines("Binary files differ")).toEqual([])
  // An added file starts at its first line, with nothing left out.
  expect(diffLines("@@ -0,0 +1 @@\n+one")).toEqual([
    { kind: "hunk", text: "" },
    { kind: "added", after: 1, text: "one" },
  ])
})

test("a replaced line says which words changed, and an unlike one does not", () => {
  const changed = (was: string, now: string) =>
    diffLines(`@@ -1 +1 @@\n-${was}\n+${now}`)
      .slice(1)
      .map((l) => l.changed && l.text.slice(...l.changed))
  expect(changed("const length = 60 // rope", "const length = 64 // rope")).toEqual(["60", "64"])
  expect(changed("cut(film)", "cut(film, 64)")).toEqual(["", ", 64"])
  expect(changed("return film", "throw Error()")).toEqual([undefined, undefined])
  // A line that was added above does not hide the counterpart.
  const lines = diffLines("@@ -1 +1,2 @@\n-const length = 60\n+// Four seconds more.\n+const length = 64")
  expect(lines.map((l) => l.changed)).toEqual([undefined, [15, 17], undefined, [15, 17]])
})
