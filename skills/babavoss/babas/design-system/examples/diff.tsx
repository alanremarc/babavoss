// Diff in use
import { Diff } from "voss"

const change = `@@ -12,4 +12,5 @@ Scene 12
 The boat leaves at dawn.
-Hold on the rope.
+Hold on the rope for four seconds.
+Cut to the pier.
 Music fades.`

export default function Script() {
  return <Diff>{change}</Diff>
}
