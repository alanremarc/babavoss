// Standalone process entry point for the Layout Composer & Design Guide surface package.
import { serveSurface } from "babavoss/core/index.ts"
import page from "./surface.ts"

await serveSurface(page, { ui: new URL("../ui", import.meta.url) })
