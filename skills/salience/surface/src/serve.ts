// Standalone process entry point for the salience surface package.
import { serveSurface } from "babavoss/core"
import page from "./surface.ts"

await serveSurface(page, { ui: new URL("../ui", import.meta.url) })
