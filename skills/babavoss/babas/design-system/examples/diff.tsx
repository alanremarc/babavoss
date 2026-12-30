// Diff in use
import { useRef } from "react"
import { Diff, useKeys } from "voss"
import type { DiffHandle } from "voss"

const now = `// Fits a film into its length.
import { fit } from "./fit.ts"

export function cut(film: Film) {
  const end = film.scenes.at(-1)
  // The rope needs four seconds.
  const length = 64
  return fit(film.scenes, length, end)
}

export const uncut = (film: Film) => film.scenes`

const change = `@@ -5,4 +5,5 @@ export function cut(film: Film) {
   const end = film.scenes.at(-1)
-  const length = 60
+  // The rope needs four seconds.
+  const length = 64
   return fit(film.scenes, length, end)
 }`

export default function Script() {
  const diff = useRef<DiffHandle>(null)
  useKeys({ n: () => diff.current!.next(), p: () => diff.current!.previous() })
  return (
    <Diff ref={diff} path="cut.ts" text={now}>
      {change}
    </Diff>
  )
}
