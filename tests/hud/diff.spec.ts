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
    { kind: "hunk", text: "function cut() {" },
    { kind: "same", line: 4, text: "one" },
    { kind: "removed", line: 5, text: "two" },
    { kind: "added", line: 5, text: "--three" },
    { kind: "same", line: 6, text: "four" },
    { kind: "hunk", text: "" },
    { kind: "removed", line: 20, text: "old" },
    { kind: "added", line: 20, text: "new" },
    { kind: "added", line: 21, text: "next" },
  ])
  expect(diffLines("Binary files differ")).toEqual([])
})
