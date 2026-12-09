// This repository's own skill surfaces' specs, run with the framework's fast ones: a test run skips dot-directories,
// so one `bun test` covers both through here. Those that start processes, *.whole.spec.ts, are run by `bun run spec:whole`.
import { Glob } from "bun"
import { existsSync } from "node:fs"
import { join } from "node:path"

const skills = join(import.meta.dir, "../.agents/skills")

if (existsSync(skills)) {
  for (const file of new Glob("*/surface/spec/**/*.spec.{ts,tsx}").scanSync(skills)) {
    if (!/\.whole\.spec\.tsx?$/.test(file)) await import(join(skills, file))
  }
}
