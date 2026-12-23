// Writes sdk/ui/theme.css from the steps in sdk/ui/theme.ts

import { join } from "node:path"
import { css } from "../sdk/ui/theme.ts"
import { KIT_ROOT } from "./build-utils.ts"

if (import.meta.main) {
  await Bun.write(join(KIT_ROOT, "theme.css"), css())
}
