// Leave an agent's feedback note in the main checkout's Voss, from any worktree and any harness.
import { dirname, join } from "node:path"

const text = process.argv.slice(2).join(" ").trim()
if (!text || text.length > 600) {
  console.error('Usage: bun run note "<what happened, and what would prevent it>" (at most 600 characters)')
  process.exit(1)
}
const git = Bun.spawnSync(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: import.meta.dir })
if (git.exitCode) throw Error("Not in a Git checkout")
const root = dirname(git.stdout.toString().trim())
const voss = join(root, "dist/voss")
if (!(await Bun.file(voss).exists())) {
  console.error("No Voss in " + root + ". Run bun run build:player there first.")
  process.exit(1)
}
// T3 Code names the thread in every shell it opens, so the note leads back to its evidence.
const thread = process.env.T3CODE_THREAD_ID
const left = Bun.spawnSync(
  [voss, "diagnostics", "notes", "leave", "--text", text, ...(thread ? ["--thread", thread] : [])],
  {
    cwd: root,
    stderr: "inherit",
  }
)
if (left.exitCode) process.exit(1)
console.log("Noted")
