// Project-local babas under .agents/skills/ whose real path is not already under skills/ or skill/ (which bun test
// scans directly): a test run skips dot-directories, so one `bun test` covers both through here without double-running
// symlinks into the checkout. Those that start processes, *.whole.spec.ts, are run by `bun run spec:whole`.
import { Glob } from "bun"
import { existsSync, realpathSync } from "node:fs"
import { join, sep } from "node:path"

const root = join(import.meta.dir, "..")
const scanned = ["skills", "skill"].filter((dir) => existsSync(join(root, dir))).map((dir) => realpathSync(join(root, dir)))
const dotSkills = join(root, ".agents/skills")

if (existsSync(dotSkills)) {
  for (const file of new Glob("*/baba/spec/**/*.spec.{ts,tsx}").scanSync(dotSkills)) {
    if (/\.whole\.spec\.tsx?$/.test(file)) continue

    const target = join(dotSkills, file)
    const real = realpathSync(target)

    if (scanned.some((dir) => real === dir || real.startsWith(`${dir}${sep}`))) continue
    await import(target)
  }
}
