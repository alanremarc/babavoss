// The shell's door: opens the session shell for any project directory, discovering UI-capable skills in project and
// user skill directories (`.agents/skills/*/surface`, `.claude/skills/*/surface`, `~/.agents/skills/*/surface`,
// `~/.claude/skills/*/surface`) and supporting ad-hoc `open_path` mounting. Every skill surface runs in its own
// isolated OS process supervised lazily on first open and reverse-proxied under `/_s/<name>/*`.
import { existsSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { join, relative, sep } from "node:path"
import { main } from "../../runtime/bv/door.ts"
import { discoverSkillSurfaces, loadProject, resolveAdhocSurface } from "../../runtime/manifest.ts"
import { defineRoot } from "../../runtime/root.ts"
import { devMode, sessionArg, sourceDirs } from "../../runtime/runtime.ts"
import { saidName } from "../../../core/session.ts"
import { sessionName } from "../../runtime/state/names.ts"
import { sanitizeSession } from "../../runtime/state/state.ts"
import { bootPaths } from "../src/boot.ts"
import { createExternalBridge } from "../src/external.ts"
import { shellUi } from "../src/hosting.ts"
import { shellState } from "../src/keep.ts"
import { patchPrefs, projectPrefsFile, projectStateDir, readPrefs } from "../src/prefs.ts"
import { shell, type SurfaceLifecycle } from "../src/surface.ts"

// The project's order of surfaces, kept with its preferences, which every worktree of the repository shares.
const ORDER = "surfaces.order"

const savedOrder = (raw: string | undefined): string[] => {
  try {
    const list: unknown = JSON.parse(raw ?? "[]")

    return Array.isArray(list) ? list.filter((name): name is string => typeof name === "string") : []
  } catch {
    return []
  }
}

/** The saved order, read again only when its file changes: another session of the project, in any worktree, may save one. */
const orderIn = (file: string) => {
  let read = { at: Number.NaN, names: [] as string[] }

  return () => {
    const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0

    if (at !== read.at) read = { at, names: savedOrder(readPrefs(file)[ORDER]) }

    return read.names
  }
}

await main("baba", async () => {
  const project = await loadProject(process.cwd())
  const projectRoot = project.root
  const dev = devMode()
  const title = project.title
  const state = shellState()
  const prefsFile = projectPrefsFile(projectRoot)
  const projectState = projectStateDir(projectRoot)
  const resolved = project.surfaces
  const supervisedSpecs = resolved.filter((s) => !s.broken && s.serve?.length)
  const broken: Record<string, string> = Object.fromEntries(
    resolved
      .filter((s) => s.broken || !s.serve?.length)
      .map((s) => [s.name, s.broken ?? `surface ${s.name} has no serve entry (src/serve.ts or package.json "baba".serve)`])
  )

  const rawArgs = process.argv.slice(2)
  const sessionId = sessionArg(rawArgs) ?? (rawArgs[0] === "--serve" ? rawArgs[1] : undefined) ?? "session"
  // The session's name, taken at its first open: what it is called.
  const name = sessionName(sessionId)
  const agentName = saidName(name)
  const stateHome = process.env.BABAVOSS_HOME ?? join(homedir(), ".baba")
  const supervisorStateDir = join(stateHome, "sessions", sanitizeSession(sessionId))
  const external = createExternalBridge({
    surfaces: supervisedSpecs,
    stateDir: supervisorStateDir,
    projectRoot,
    ...(projectState && { projectStateDir: projectState }),
    dev,
    ...(prefsFile && { prefsFile }),
  })

  const lifecycle: SurfaceLifecycle = {
    mount(targetPath) {
      const spec = resolveAdhocSurface(targetPath, projectRoot)

      if (spec.broken) throw new Error(spec.broken)
      if (!spec.serve?.length) throw new Error(`surface at ${targetPath} has no serve entry (src/serve.ts or package.json "baba".serve)`)

      return { name: spec.name, surface: external.registerSurface(spec) }
    },
    resolve(name) {
      const spec = discoverSkillSurfaces(projectRoot).find((s) => s.name === name && !s.broken && s.serve?.length)

      return spec ? { surface: external.registerSurface(spec), global: spec.scope === "global" } : undefined
    },
  }

  return {
    root: defineRoot({
      name: "baba",
      ui: shellUi(new URL("../ui/", import.meta.url), {
        follow: dev,
        prefsFile,
      }),
      surface: shell(external.surfaces, {
        title,
        agent: agentName,
        broken,
        lifecycle,
        global: supervisedSpecs.filter((s) => s.scope === "global").map((s) => s.name),
        skillOf: (surface: string) => {
          const dir = external.skillDir(surface)
          const file = dir && join(dir, "SKILL.md")

          if (!file || !existsSync(file)) return undefined

          const home = homedir()
          const inProject = relative(projectRoot, file)

          return !inProject.startsWith("..") ? inProject : file.startsWith(home + sep) ? `~${file.slice(home.length)}` : file
        },
        ...(prefsFile && { order: { saved: orderIn(prefsFile), save: (names: string[]) => void patchPrefs(prefsFile, { [ORDER]: JSON.stringify(names) }) } }),
        stamp: external.stamp,
      }),
      boot: bootPaths,
      keep: state.keep,
    }),
    serve: {
      dev,
      agent: agentName,
      proxy: external.proxy,
      watch: sourceDirs(),
      codeChanged: () => external.changedCode(),
    },
  }
})
