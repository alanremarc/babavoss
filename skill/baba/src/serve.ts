// Standalone process entry point for the root skill's baba, the shell's own places: the microscope over skill promptware, and settings.
import { serveBaba } from "babavoss/core"
import page from "./baba.ts"

await serveBaba(page, { ui: new URL("../ui", import.meta.url) })
