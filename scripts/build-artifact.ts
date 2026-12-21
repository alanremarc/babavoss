// Builds a skill's packed dist/ into a Claude artifact folder: same ui.js and styles, with the MCP bridge in place of the daemon's bootstrap

import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { ARTIFACT_TOOLS } from "../sdk/client/artifact.ts"
import { RELAY_RULES } from "../sdk/client/artifact-relay.ts"
import type { SurfaceManifest } from "../sdk/contracts/index.ts"
import { createBabavossBuildPlugin, pathExists, REPO_ROOT } from "./build-utils.ts"

export const LOCAL_MCP_SERVER = "host:babavoss"

export interface BuiltArtifact {
  readonly outDir: string
  readonly files: readonly string[]
  /** What to declare for the page when creating the artifact; `desktop` only lets it offer to install itself, and `db` carries the relay. */
  readonly capabilities: {
    readonly desktop: Record<string, never>
    readonly db?: { readonly rules: typeof RELAY_RULES }
    readonly mcp: { readonly servers: readonly { server: string; tools: readonly string[] }[] }
  }
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;")
}

export async function buildArtifact(options: {
  readonly skillDir: string
  readonly outDir: string
  readonly server?: string
}): Promise<BuiltArtifact> {
  const { skillDir, outDir, server = LOCAL_MCP_SERVER } = options
  const manifest = JSON.parse(await readFile(join(skillDir, "surface.json"), "utf8")) as SurfaceManifest
  const distDir = resolve(skillDir, manifest.dist)

  if (!(await pathExists(join(distDir, "ui.js")))) {
    throw new Error(`${manifest.name} has no dist/ui.js; an artifact needs a skill with a built page`)
  }

  if (await pathExists(outDir)) {
    const existing = await readdir(outDir)

    if (existing.length > 0 && !existing.includes("artifact-boot.js")) {
      throw new Error(`${outDir} holds files that are not a built artifact; choose an empty folder`)
    }
  }
  await rm(outDir, { recursive: true, force: true })
  await mkdir(outDir, { recursive: true })

  // surface.js stays behind: the page's logic runs once, in the page BabaVoss holds.
  const names = (await readdir(distDir)).filter((name) => name !== "surface.js" && name !== "index.html")

  for (const name of names) {
    await cp(join(distDir, name), join(outDir, name), { recursive: true })
  }

  const stylesPath = join(outDir, "styles.css")
  const hasStyles = names.includes("styles.css")

  if (hasStyles) {
    // dist/ is served at the root of its own origin; an artifact's files are not.
    const css = await readFile(stylesPath, "utf8")
    await writeFile(stylesPath, css.replace(/url\((["']?)\/(?!\/)/g, "url($1./"), "utf8")
  }

  const boot = await Bun.build({
    entrypoints: [join(REPO_ROOT, "sdk", "client", "artifact-boot.ts")],
    outdir: outDir,
    target: "browser",
    format: "esm",
    naming: { entry: "artifact-boot.js" },
    plugins: [createBabavossBuildPlugin("babavoss-artifact", REPO_ROOT)],
  })

  if (!boot.success) {
    throw new Error(`Building the artifact bridge failed: ${boot.logs.map((log) => log.message).join("\n")}`)
  }

  const title = `BabaVoss ${manifest.name}`
  await writeFile(
    join(outDir, "index.html"),
    `<!DOCTYPE html>
<html lang="en" data-baba-server="${escapeHtml(server)}" data-baba-page="${escapeHtml(manifest.name)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <meta name="claude:search" content="${escapeHtml(`Live BabaVoss page. ${manifest.description}. It shows and changes the page held by BabaVoss on the owner's computer.`)}" />
${hasStyles ? `  <link rel="stylesheet" href="./styles.css" />\n` : ""}  <script type="module" src="./artifact-boot.js"></script>
</head>
<body>
  <div id="app"></div>
  <script type="module" src="./ui.js"></script>
</body>
</html>
`,
    "utf8",
  )

  return {
    outDir,
    files: (await readdir(outDir)).sort(),
    capabilities: {
      desktop: {},
      ...(server.startsWith("host:") ? { db: { rules: RELAY_RULES } } : {}),
      mcp: { servers: [{ server, tools: ARTIFACT_TOOLS }] },
    },
  }
}

if (import.meta.main) {
  const [skill, out, server] = process.argv.slice(2)

  if (!skill) {
    console.error("Usage: bun scripts/build-artifact.ts <skill> [outDir] [server]")
    process.exit(1)
  }
  const built = await buildArtifact({
    skillDir: join(REPO_ROOT, "skills", skill),
    outDir: resolve(out ?? join(REPO_ROOT, ".cache", "artifacts", skill)),
    server,
  })
  console.log(`${built.outDir}: ${built.files.length} files`)
  console.log(`capabilities: ${JSON.stringify(built.capabilities)}`)
}
