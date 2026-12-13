// Project-local skill surfaces under .agents/skills/ whose real path is not already under skills/ (which bun test
// scans directly): a test run skips dot-directories, so one `bun test` covers both through here without double-running
// symlinks into skills/. Those that start processes, *.whole.spec.ts, are run by `bun run spec:whole`.
import { Glob } from "bun"
import { existsSync, realpathSync } from "node:fs"
import { join, sep } from "node:path"

const root = join(import.meta.dir, "..")
const skillsDir = existsSync(join(root, "skills")) ? realpathSync(join(root, "skills")) : ""
const dotSkills = join(root, ".agents/skills")

if (existsSync(dotSkills)) {
  for (const file of new Glob("*/surface/spec/**/*.spec.{ts,tsx}").scanSync(dotSkills)) {
    if (/\.whole\.spec\.tsx?$/.test(file)) continue

    const target = join(dotSkills, file)
    const real = realpathSync(target)

    if (skillsDir && (real === skillsDir || real.startsWith(`${skillsDir}${sep}`))) continue
    await import(target)
  }
}
