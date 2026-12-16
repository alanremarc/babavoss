// Standalone process entry point for the baba skill's baba, the microscope over skill promptware.
import { serveBaba } from "babavoss/core"
import page from "./baba.ts"

await serveBaba(page, { ui: new URL("../ui", import.meta.url) })
