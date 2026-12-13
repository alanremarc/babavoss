// The running babavoss package version and GitHub repository slug.
import { readFileSync } from "node:fs"

/** The framework's version as its package says now: every version on the repository's main is a release, tagged vX.Y.Z. */
export const running = () => (JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version
/** The framework's version as this process loaded it. */
export const VERSION = running()
export const REPOSITORY = "alanremarc/babavoss"
