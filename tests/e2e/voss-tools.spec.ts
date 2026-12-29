// Prove a second skill, worktree isolation and evidence against the unmodified player binary.
import { test, expect } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtemp, mkdir, writeFile, rm, symlink, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { createHash } from "node:crypto"
import { buildTools } from "../../scripts/build-tools.ts"

test("a registered skill works headlessly against a linked checkout with an independent grant", async () => {
  const temp = await mkdtemp(join(tmpdir(), "voss-tools-"))
  const home = join(temp, "data")
  const repo = join(temp, "library")
  const tree = join(temp, "review")
  const skill = join(repo, "skills/review")
  const grant = join(home, "grants/library/skills/review.sha256")
  const binary = resolve(import.meta.dir, "../../dist/voss")
  const env = { ...process.env, VOSS_HOME: home, BABAVOSS_DATA: home, BABAVOSS_PORT: "0" }
  const run = (command: string[], code = 0) => {
    const proc = Bun.spawnSync(command, { cwd: repo, env })
    if (proc.exitCode !== code) throw Error(proc.stderr.toString())
    return (code ? proc.stderr : proc.stdout).toString().trim()
  }
  const git = (...args: string[]) =>
    run([
      "git",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ])
  const cli = [binary, "--project", "library@review"]
  const command = [...cli, "review", "notes", "count"]
  try {
    await mkdir(join(skill, "tools"), { recursive: true })
    await mkdir(join(home, "projects"), { recursive: true })
    await symlink(repo, join(home, "projects/library"))
    await writeFile(join(skill, "SKILL.md"), "# Review")
    await writeFile(
      join(skill, "tools/index.ts"),
      `// Count occurrences in the approved snapshot.
      import { tool } from ${JSON.stringify(resolve(import.meta.dir, "../../hud/contracts/tools.ts"))}
      export default { tools: { "notes.count": tool({
        description: "Count occurrences", cli: true, checkout: true,
        input: { word: "string" }, output: "number",
        source: { kind: "tracked", roots: ["notes"], suffix: ".md" }
      }, ({ word }, files) => Object.values(files).join("").split(word).length - 1) } }
    `
    )
    await mkdir(join(repo, "notes"))
    await writeFile(join(repo, "notes/first.md"), "orchid")
    await writeFile(join(repo, "outside.md"), "orchid")
    await symlink("../outside.md", join(repo, "notes/link.md"))
    git("init", "-b", "main")
    git("add", ".")
    git("commit", "-m", "fixture")
    git("worktree", "add", "-b", "feature", tree)
    await writeFile(join(tree, "notes/first.md"), "orchid orchid")
    await writeFile(join(tree, "notes/new.md"), "orchid")
    await writeFile(join(tree, "skills/review/tools/index.ts"), "throw Error('wrong checkout')")
    await buildTools(skill)
    expect(run([...cli, "tools"])).not.toContain("notes count")
    const bundle = join(skill, "dist/tools.json")
    const digest = createHash("sha256")
      .update(await readFile(bundle))
      .digest("hex")
    await mkdir(join(home, "grants/library/skills"), { recursive: true })
    await writeFile(grant, digest)
    expect(run([...command, "--help"])).toContain("--word <string>")
    expect(run([...command, "--word", "orchid"])).toBe("2")
    expect(run([...command, "--other", "orchid"], 1)).toContain("invalid_input")
    await writeFile(bundle, "changed")
    expect(run([...command, "--word", "orchid"], 1)).toContain("tool_unavailable")
    const db = new Database(join(home, "voss.sqlite"), { readonly: true })
    try {
      const rows = db.query("SELECT value FROM personal WHERE kind = 'invocation'").all()
      expect(rows).toHaveLength(3)
      const records = JSON.stringify(rows)
      expect(records).toContain("completed")
      expect(records).toContain("invalid_input")
      expect(records).toContain("library@review")
      expect(records).not.toContain("orchid")
    } finally {
      db.close()
    }
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}, 15000)
