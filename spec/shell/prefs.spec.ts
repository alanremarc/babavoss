// Canonical project UI preferences cache: resolved to the main git worktree's .baba/.state/prefs.json so linked
// worktrees and new sessions share sidebar widths, collapse states, and tree folds instead of starting over.
import { afterEach, describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { mainWorktree, patchPrefs, projectPrefsFile, readPrefs } from "../../framework/shell/src/prefs.ts"
import { shellUi, withSettings } from "../../framework/shell/src/hosting.ts"

const dirs: string[] = []
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("canonical worktree preferences", () => {
  it("resolves a linked git worktree to the main worktree root and leaves normal, submodule, and non-git directories alone", () => {
    const base = temp("babavoss-prefs-wt-")
    const main = join(base, "repo")
    const wt = join(base, "wt-feature")
    const gitdir = join(main, ".git", "worktrees", "feat")

    mkdirSync(gitdir, { recursive: true })
    mkdirSync(wt, { recursive: true })
    writeFileSync(join(gitdir, "commondir"), "../..\n")
    writeFileSync(join(wt, ".git"), `gitdir: ${gitdir}\n`)

    expect(mainWorktree(wt)).toBe(main)
    expect(mainWorktree(main)).toBe(main)

    // A submodule has a .git file without a commondir file: stays local.
    const sub = join(base, "sub")
    const subGitdir = join(main, ".git", "modules", "sub")

    mkdirSync(subGitdir, { recursive: true })
    mkdirSync(sub, { recursive: true })
    writeFileSync(join(sub, ".git"), `gitdir: ${subGitdir}\n`)
    expect(mainWorktree(sub)).toBe(sub)

    // Non-git directory stays local.
    const plain = temp("babavoss-prefs-plain-")

    expect(mainWorktree(plain)).toBe(plain)
  })

  it("places prefs.json in the main worktree's .baba/.state when main has .baba/, else falls back to the local worktree", () => {
    const base = temp("babavoss-prefs-file-")
    const main = join(base, "repo")
    const wt = join(base, "wt-feature")
    const gitdir = join(main, ".git", "worktrees", "feat")

    mkdirSync(gitdir, { recursive: true })
    mkdirSync(join(wt, ".baba"), { recursive: true })
    writeFileSync(join(gitdir, "commondir"), "../..\n")
    writeFileSync(join(wt, ".git"), `gitdir: ${gitdir}\n`)

    // Before main has .baba/, fall back to the local worktree so we never create an untracked .baba/ in main.
    expect(projectPrefsFile(join(wt, ".baba"), {})).toBe(join(wt, ".baba", ".state", "prefs.json"))

    // Once main has .baba/, resolve to main's canonical state cache.
    mkdirSync(join(main, ".baba"), { recursive: true })
    expect(projectPrefsFile(join(wt, ".baba"), {})).toBe(join(main, ".baba", ".state", "prefs.json"))

    // Environment override always wins.
    expect(projectPrefsFile(join(wt, ".baba"), { BABAVOSS_PROJECT_PREFS: "/tmp/custom-prefs.json" })).toBe("/tmp/custom-prefs.json")

    // Skill-native project root (no .baba/): both main and linked worktree share one canonical file under BABAVOSS_HOME/prefs/.
    const skillHome = temp("babavoss-prefs-home-")
    const mainFile = projectPrefsFile(main, { BABAVOSS_HOME: skillHome })
    const wtFile = projectPrefsFile(wt, { BABAVOSS_HOME: skillHome })

    expect(mainFile).toBeDefined()
    expect(wtFile).toBe(mainFile)
    expect(mainFile!.startsWith(join(skillHome, "prefs"))).toBe(true)
  })

  it("reads tolerantly, merges patches atomically, and deletes keys patched with null", () => {
    const file = join(temp("babavoss-prefs-rw-"), "prefs.json")

    expect(readPrefs(file)).toEqual({})
    expect(patchPrefs(file, { "babavoss.sidebar.guide.size": "28.50", "babavoss.sidebar.guide.open": "1" })).toEqual({
      "babavoss.sidebar.guide.size": "28.50",
      "babavoss.sidebar.guide.open": "1",
    })
    expect(patchPrefs(file, { "babavoss.sidebar.guide.open": "0", "babavoss.sidebar.canvas.open": "1" })).toEqual({
      "babavoss.sidebar.guide.size": "28.50",
      "babavoss.sidebar.guide.open": "0",
      "babavoss.sidebar.canvas.open": "1",
    })
    expect(patchPrefs(file, { "babavoss.sidebar.canvas.open": null })).toEqual({
      "babavoss.sidebar.guide.size": "28.50",
      "babavoss.sidebar.guide.open": "0",
    })

    writeFileSync(file, "{bad json")
    expect(readPrefs(file)).toEqual({})
  })

  it("injects prefs into #babavoss-settings and serves GET/PATCH /_/prefs.json from shellUi", async () => {
    const dir = temp("babavoss-prefs-http-")
    const prefsFile = join(dir, "prefs.json")
    const settingsFile = join(dir, "settings.json")
    const dist = join(dir, "dist")

    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, "index.html"), "<html><head></head><body>ok</body></html>")
    patchPrefs(prefsFile, { "babavoss.sidebar.guide.size": "31.00" })

    const html = withSettings("<html><head></head></html>", settingsFile, () => "light", prefsFile)
    const injected = JSON.parse(/<script type="application\/json" id="babavoss-settings">(.*?)<\/script>/.exec(html)![1]!) as { prefs?: Record<string, string> }

    expect(injected.prefs).toEqual({ "babavoss.sidebar.guide.size": "31.00" })

    const server = createServer()
    const hosted = await shellUi(dir, { follow: false, prefsFile })(server)

    server.on("request", (req, res) => {
      hosted.assets(req, res, () => {
        res.writeHead(404)
        res.end()
      })
    })
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready))

    const { port } = server.address() as { port: number }
    const base = `http://127.0.0.1:${port}`

    try {
      const initial = await fetch(`${base}/_/prefs.json`)

      expect(initial.status).toBe(200)
      expect(await initial.json()).toEqual({ "babavoss.sidebar.guide.size": "31.00" })

      const patched = await fetch(`${base}/_/prefs.json`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ "babavoss.sidebar.settings.open": "0" }),
      })

      expect(patched.status).toBe(200)
      expect(await patched.json()).toEqual({ "babavoss.sidebar.guide.size": "31.00", "babavoss.sidebar.settings.open": "0" })
      expect(readPrefs(prefsFile)).toEqual({ "babavoss.sidebar.guide.size": "31.00", "babavoss.sidebar.settings.open": "0" })
    } finally {
      server.closeAllConnections()
      await new Promise<void>((done) => server.close(() => done()))
      await hosted.close()
    }
  })
})
