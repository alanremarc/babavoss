// Diff in use
import { Diff } from "voss"

const change = `@@ -12,4 +12,5 @@ export function cut(film: Film) {
   const end = film.scenes.at(-1)
-  const length = 60
+  // The rope needs four seconds.
+  const length = 64
   return fit(film.scenes, length, end)
 }`

export default function Script() {
  return <Diff path="cut.ts">{change}</Diff>
}
