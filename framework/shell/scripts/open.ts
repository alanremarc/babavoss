// The shell's door: opens the shell of a project (`baba.json` or `.baba/`) in a session, or serves the session's
// runtime (`baba start` or cold open from `.baba/node_modules/.bin/baba`). Surfaces declared in `baba.json` as
// standalone packages (`serve` or `src/serve.ts`) run in isolated OS processes supervised lazily on first open and
// reverse-proxied under `/_s/<name>/*`; legacy `.baba/surfaces/*` without `baba.json` continue loading in-process.
import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { main } from "../../core/bv/door.ts"
import { loadProject, MANIFEST_FILE, resolveSurfacePackage } from "../../core/manifest.ts"
import { devMode, sessionArg, sourceDirs } from "../../core/runtime/runtime.ts"
import { defineRoot } from "../../core/root.ts"
import { findBaba, stateMade, surfaces as discoverSurfaces, SURFACES_DIR } from "../../core/provision.ts"
import { shellState } from "../src/archive.ts"
import { bootPaths } from "../src/boot.ts"
import { createExternalBridge } from "../src/external.ts"
import { shellUi } from "../src/hosting.ts"
import { loadSurfaces, type Loaders } from "../src/loading.ts"
import { projectPrefsFile } from "../src/prefs.ts"
import { createCleanSurface, deleteProjectSurface } from "../src/scaffold.ts"
import { shell, type SurfaceLifecycle } from "../src/surface.ts"

const project = await loadProject(process.cwd())
const baba = project?.baba ?? findBaba(process.cwd())
const hasManifest = Boolean(project?.manifestFile)
const dev = devMode(project?.dev)
const title = project?.title
const state = shellState()
const prefsFile = projectPrefsFile(baba)

// Partition surfaces: when `baba.json` is present, packages with `serve` run process-isolated via the supervisor;
// otherwise legacy `.baba/surfaces/*/src/surface.ts` load in-process (and serve-only packages still use the supervisor).
const resolved = project?.surfaces ?? []
const supervisedSpecs = resolved.filter((s) => !s.broken && s.serve?.length && (hasManifest || !s.surfaceFile))
const inProcessSpecs = resolved.filter((s) => !s.broken && s.surfaceFile && (!hasManifest || !s.serve?.length))
const manifestBroken: Record<string, string> = Object.fromEntries(resolved.filter((s) => s.broken).map((s) => [s.name, s.broken!]))

const loaders: Loaders = Object.fromEntries(inProcessSpecs.map((s) => [s.name, () => import(s.surfaceFile!)]))
const loaded = await loadSurfaces(loaders, project?.root ?? (baba ? dirname(baba) : process.cwd()))

const sessionId = sessionArg(process.argv.slice(2)) ?? "session"
const supervisorStateDir = baba ? join(stateMade(baba), "sessions", sessionId) : join(project?.root ?? process.cwd(), ".baba/.state/sessions", sessionId)
const projectRoot = project?.root ?? (baba ? dirname(baba) : undefined)
const external =
  supervisedSpecs.length || projectRoot
    ? createExternalBridge({
        surfaces: supervisedSpecs,
        stateDir: supervisorStateDir,
        ...(projectRoot && { projectRoot }),
        dev,
        ...(prefsFile && { prefsFile }),
      })
    : undefined

const allSurfaces = { ...loaded.surfaces, ...(external?.surfaces ?? {}) }
const allBroken = { ...manifestBroken, ...loaded.broken }
const initial = baba ? discoverSurfaces(baba) : []
let initialKey = initial.join(",")
const manifestPath = project?.manifestFile ?? (projectRoot ? join(projectRoot, MANIFEST_FILE) : undefined)
let initialManifest = manifestPath && existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : undefined
const surfacesDir = baba ? join(baba, SURFACES_DIR) : undefined
const watchDirs = [...sourceDirs(), ...(surfacesDir && existsSync(surfacesDir) ? [surfacesDir] : [])]
const manifestChanged = () => {
  if (!manifestPath || initialManifest === undefined) return undefined
  try {
    return readFileSync(manifestPath, "utf8") !== initialManifest ? manifestPath : undefined
  } catch {
    return manifestPath
  }
}

const syncManifestSnapshot = () => {
  if (manifestPath && existsSync(manifestPath)) initialManifest = readFileSync(manifestPath, "utf8")
  if (baba) initialKey = discoverSurfaces(baba).join(",")
}

const lifecycle: SurfaceLifecycle | undefined =
  projectRoot && external
    ? {
        create(name, description) {
          createCleanSurface(projectRoot, name, description)
          syncManifestSnapshot()
          const spec = resolveSurfacePackage(name, `./.baba/${SURFACES_DIR}/${name}`, projectRoot)

          if (spec.broken) throw new Error(spec.broken)

          return external.registerSurface(spec)
        },
        async delete(name) {
          await external.unregisterSurface(name)
          const res = deleteProjectSurface(projectRoot, name)

          syncManifestSnapshot()

          return res
        },
      }
    : undefined

await main(
  defineRoot({
    name: "baba",
    ui: shellUi(baba ?? new URL("../ui/", import.meta.url), {
      follow: dev,
      prefsFile,
    }),
    surface: shell(allSurfaces, baba ?? project?.root, allBroken, undefined, title, state.archive, lifecycle),
    boot: bootPaths,
    keep: state.keep,
    started: state.started,
  }),
  {
    dev,
    ...(external && { proxy: external.proxy }),
    ...(baba && {
      watch: watchDirs,
      code: Object.keys(loaded.broken).map((name) => join(baba, SURFACES_DIR, name)),
      codeChanged: () => manifestChanged() ?? (!hasManifest && discoverSurfaces(baba).join(",") !== initialKey ? surfacesDir : undefined),
    }),
    ...(!baba && project?.manifestFile && { codeChanged: manifestChanged }),
  },
)
