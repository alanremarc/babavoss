// Standalone process entry point for the Imagine baba package.
import { serveBaba } from "babavoss/core"
import page from "./baba.ts"

await serveBaba(page, { ui: new URL("../ui", import.meta.url) })
