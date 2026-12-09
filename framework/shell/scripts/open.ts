// The shell's door: opens the shell of a .baba/ in a session, or serves the session's runtime (`baba start` or cold open
// from `.baba/node_modules/.bin/baba`). Surfaces under `.baba/surfaces/` are discovered dynamically at runtime (no
// generated `.root/` directory). Each surface loads independently: one whose code does not load is listed as broken,
// while the shell starts with the rest (loading.ts). In dev mode (`.baba/baba.config.ts` `dev: true` or `BABAVOSS_DEV=1`),
// adding, removing, or editing a surface restarts the runtime automatically; in normal mode the change is reported until
// the agent restarts it.
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { main } from "../../core/bv/door.ts"
import { devMode, sourceDirs } from "../../core/runtime/runtime.ts"
import { loadConfig, titleOf, type Config } from "../../core/config.ts"
import { defineRoot } from "../../core/root.ts"
import { findBaba, surfaces as discoverSurfaces, SURFACES_DIR } from "../../core/provision.ts"
import { shellState } from "../src/archive.ts"
import { bootPaths } from "../src/boot.ts"
import { shellUi } from "../src/hosting.ts"
import { loadSurfaces, type Loaders } from "../src/loading.ts"
import { projectPrefsFile } from "../src/prefs.ts"
import { shell } from "../src/surface.ts"

const baba = findBaba(process.cwd())
const initial = baba ? discoverSurfaces(baba) : []
const loaders: Loaders = baba
  ? Object.fromEntries(initial.map((name) => [name, () => import(join(baba, SURFACES_DIR, name, "src/surface.ts"))]))
  : {}
const { surfaces, broken } = baba ? await loadSurfaces(loaders, dirname(baba)) : { surfaces: {}, broken: {} }
const initialKey = initial.join(",")

// The root's title is the configuration's, or the project directory's name; where there is no .baba/, the page is the shell's own, with no surface to hold.
const config: Config = baba ? await loadConfig(baba).catch(() => ({})) : {}
const title = baba ? titleOf(config, baba) : undefined
const dev = devMode(config.dev)
const state = shellState()
const surfacesDir = baba ? join(baba, SURFACES_DIR) : undefined

await main(
  defineRoot({
    name: "baba",
    ui: shellUi(baba ?? new URL("../ui/", import.meta.url), {
      follow: dev,
      prefsFile: projectPrefsFile(baba),
    }),
    surface: shell(surfaces, baba, broken, undefined, title, state.archive),
    boot: bootPaths,
    keep: state.keep,
    started: state.started,
  }),
  baba
    ? {
        dev,
        watch: [...sourceDirs(), ...(surfacesDir && existsSync(surfacesDir) ? [surfacesDir] : [])],
        code: Object.keys(broken).map((name) => join(baba, SURFACES_DIR, name)),
        codeChanged: () => (discoverSurfaces(baba).join(",") !== initialKey ? surfacesDir : undefined),
      }
    : { dev },
)
