// The shell's door: opens the session shell for any project directory, discovering UI-capable skills in project and
// user skill directories (`.agents/skills/*/surface`, `.claude/skills/*/surface`, `~/.agents/skills/*/surface`,
// `~/.claude/skills/*/surface`) and supporting ad-hoc `open_path` mounting. Every skill surface runs in its own
// isolated OS process supervised lazily on first open and reverse-proxied under `/_s/<name>/*`.
import { homedir } from "node:os"
import { join } from "node:path"
import { main } from "../../core/bv/door.ts"
import { discoverSkillSurfaces, loadProject, resolveAdhocSurface } from "../../core/manifest.ts"
import { defineRoot } from "../../core/root.ts"
import { devMode, sessionArg, sourceDirs } from "../../core/runtime/runtime.ts"
import { saidName } from "../../core/session.ts"
import { sessionName } from "../../core/state/names.ts"
import { sanitizeSession } from "../../core/state/state.ts"
import { bootPaths } from "../src/boot.ts"
import { createExternalBridge } from "../src/external.ts"
import { shellUi } from "../src/hosting.ts"
import { shellState } from "../src/keep.ts"
import { projectPrefsFile } from "../src/prefs.ts"
import { shell, type SurfaceLifecycle } from "../src/surface.ts"

await main("baba", async () => {
  const project = await loadProject(process.cwd())
  const projectRoot = project.root
  const dev = devMode()
  const title = project.title
  const state = shellState()
  const prefsFile = projectPrefsFile(projectRoot)
  const resolved = project.surfaces
  const supervisedSpecs = resolved.filter((s) => !s.broken && s.serve?.length)
  const broken: Record<string, string> = Object.fromEntries(
    resolved
      .filter((s) => s.broken || !s.serve?.length)
      .map((s) => [s.name, s.broken ?? `surface ${s.name} has no serve entry (src/serve.ts or package.json "baba".serve)`])
  )

  const rawArgs = process.argv.slice(2)
  const sessionId = sessionArg(rawArgs) ?? (rawArgs[0] === "--serve" ? rawArgs[1] : undefined) ?? "session"
  // The session's name, taken at its first open: what it is called, and where its page stands at the front door.
  const name = sessionName(sessionId)
  const agentName = saidName(name)
  const mount = `/${name}`
  const stateHome = process.env.BABAVOSS_HOME ?? join(homedir(), ".baba")
  const supervisorStateDir = join(stateHome, "sessions", sanitizeSession(sessionId))
  const external = createExternalBridge({
    surfaces: supervisedSpecs,
    stateDir: supervisorStateDir,
    projectRoot,
    mount,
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

      return spec ? external.registerSurface(spec) : undefined
    },
  }

  return {
    root: defineRoot({
      name: "baba",
      ui: shellUi(new URL("../ui/", import.meta.url), {
        follow: dev,
        prefsFile,
        mount,
      }),
      surface: shell(external.surfaces, {
        title,
        agent: agentName,
        broken,
        lifecycle,
        singleton: Object.keys(external.surfaces),
      }),
      boot: bootPaths,
      keep: state.keep,
    }),
    serve: {
      dev,
      agent: agentName,
      mount,
      proxy: external.proxy,
      watch: sourceDirs(),
      codeChanged: () => external.changedCode(),
    },
  }
})
