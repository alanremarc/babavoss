// The shell's door: opens the session shell for any project directory, discovering UI-capable skills in project and
// user skill directories (`.agents/skills/*/surface`, `.claude/skills/*/surface`, `~/.agents/skills/*/surface`,
// `~/.claude/skills/*/surface`), supporting ad-hoc `open_path` mounting, and remaining compatible with legacy
// `baba.json` / `.baba/surfaces/*`. Skill surfaces run in isolated OS processes supervised lazily on first open and
// reverse-proxied under `/_s/<name>/*`.
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { main } from "../../core/bv/door.ts"
import {
  discoverSkillSurfaces,
  loadProject,
  resolveAdhocSurface,
  resolveSurfacePackage,
  SKILL_ROOTS,
  SKILL_SURFACE_SUBDIR,
} from "../../core/manifest.ts"
import { devMode, sessionArg, sourceDirs } from "../../core/runtime/runtime.ts"
import { defineRoot } from "../../core/root.ts"
import { STATE_DIR, stateMade, surfaces as discoverSurfaces, SURFACES_DIR } from "../../core/provision.ts"
import { shellState } from "../src/archive.ts"
import { bootPaths } from "../src/boot.ts"
import { createExternalBridge } from "../src/external.ts"
import { shellUi } from "../src/hosting.ts"
import { loadSurfaces, type Loaders } from "../src/loading.ts"
import { projectPrefsFile } from "../src/prefs.ts"
import { createCleanSurface, deleteProjectSurface, renameProjectSurface } from "../src/scaffold.ts"
import { shell, type SurfaceLifecycle } from "../src/surface.ts"

const project = await loadProject(process.cwd())
const baba = project.baba
const projectRoot = project.root
const hasManifest = Boolean(project.manifestFile)
const dev = devMode(project.dev)
const title = project.title
const state = shellState()
const prefsFile = projectPrefsFile(baba ?? projectRoot)

// Partition surfaces: skill surfaces and manifest-declared packages with `serve` run process-isolated via the
// supervisor; legacy `.baba/surfaces/*/src/surface.ts` without `baba.json` continue loading in-process.
const resolved = project.surfaces
const isIsolated = (s: (typeof resolved)[number]) => Boolean(s.serve?.length && (s.scope !== undefined || hasManifest || !s.surfaceFile))
const supervisedSpecs = resolved.filter((s) => !s.broken && isIsolated(s))
const inProcessSpecs = resolved.filter((s) => !s.broken && s.surfaceFile && !isIsolated(s))
const manifestBroken: Record<string, string> = Object.fromEntries(resolved.filter((s) => s.broken).map((s) => [s.name, s.broken!]))

const loaders: Loaders = Object.fromEntries(inProcessSpecs.map((s) => [s.name, () => import(s.surfaceFile!)]))
const loaded = await loadSurfaces(loaders, projectRoot)

const sessionId = sessionArg(process.argv.slice(2)) ?? "session"
const stateHome = baba ? stateMade(baba) : (process.env.BABAVOSS_HOME ?? join(homedir(), ".baba", STATE_DIR))
const supervisorStateDir = join(stateHome, "sessions", sessionId)
const external = createExternalBridge({
  surfaces: supervisedSpecs,
  stateDir: supervisorStateDir,
  projectRoot,
  dev,
  ...(prefsFile && { prefsFile }),
})

const allSurfaces = { ...loaded.surfaces, ...external.surfaces }
const allBroken = { ...manifestBroken, ...loaded.broken }
const skillKey = () => discoverSkillSurfaces(projectRoot).map((s) => `${s.name}:${s.dir}`).join(",")
let initialSkillKey = skillKey()
const initialLegacy = baba ? discoverSurfaces(baba) : []
let initialLegacyKey = initialLegacy.join(",")
const manifestPath = project.manifestFile
let initialManifest = manifestPath && existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : undefined
const surfacesDir = baba ? join(baba, SURFACES_DIR) : undefined
const skillDirs = SKILL_ROOTS.map((sub) => join(projectRoot, sub)).filter((dir) => existsSync(dir))
const watchDirs = [...sourceDirs(), ...skillDirs, ...(surfacesDir && existsSync(surfacesDir) ? [surfacesDir] : [])]
const manifestChanged = () => {
  if (!manifestPath || initialManifest === undefined) return undefined
  try {
    return readFileSync(manifestPath, "utf8") !== initialManifest ? manifestPath : undefined
  } catch {
    return manifestPath
  }
}

const syncSnapshots = () => {
  initialSkillKey = skillKey()
  if (manifestPath && existsSync(manifestPath)) initialManifest = readFileSync(manifestPath, "utf8")
  if (baba) initialLegacyKey = discoverSurfaces(baba).join(",")
}

const lifecycle: SurfaceLifecycle = {
  create(name) {
    const created = createCleanSurface(projectRoot, name)

    syncSnapshots()
    const spec = resolveSurfacePackage(name, `./.agents/skills/${name}/${SKILL_SURFACE_SUBDIR}`, projectRoot, homedir(), {
      scope: "project",
      skillDir: created.skillDir,
    })

    if (spec.broken) throw new Error(spec.broken)

    return external.registerSurface(spec)
  },
  async rename(from, to) {
    await external.unregisterSurface(from)
    const renamed = renameProjectSurface(projectRoot, from, to)

    syncSnapshots()
    const spec = resolveSurfacePackage(to, `./.agents/skills/${to}/${SKILL_SURFACE_SUBDIR}`, projectRoot, homedir(), {
      scope: "project",
      skillDir: renamed.skillDir,
    })

    if (spec.broken) throw new Error(spec.broken)

    return external.registerSurface(spec)
  },
  async delete(name) {
    await external.unregisterSurface(name)
    const res = deleteProjectSurface(projectRoot, name)

    syncSnapshots()

    return res
  },
  mount(targetPath) {
    const spec = resolveAdhocSurface(targetPath, projectRoot)

    if (spec.broken) throw new Error(spec.broken)
    if (!spec.serve?.length) throw new Error(`surface at ${targetPath} has no serve entry (src/serve.ts or package.json "baba".serve)`)

    return { name: spec.name, surface: external.registerSurface(spec) }
  },
}

const codeChanged = () => {
  const m = manifestChanged()

  if (m) return m
  if (skillKey() !== initialSkillKey) return join(projectRoot, ".agents/skills")
  if (baba && !hasManifest && discoverSurfaces(baba).join(",") !== initialLegacyKey) return surfacesDir

  return undefined
}

const uiRoot = baba && existsSync(join(baba, "package.json")) ? baba : new URL("../ui/", import.meta.url)

await main(
  defineRoot({
    name: "baba",
    ui: shellUi(uiRoot, {
      follow: dev,
      prefsFile,
    }),
    surface: shell(allSurfaces, baba ?? projectRoot, allBroken, undefined, title, state.archive, lifecycle),
    boot: bootPaths,
    keep: state.keep,
    started: state.started,
  }),
  {
    dev,
    proxy: external.proxy,
    watch: watchDirs,
    ...(baba && { code: Object.keys(loaded.broken).map((name) => join(baba, SURFACES_DIR, name)) }),
    codeChanged,
  },
)
