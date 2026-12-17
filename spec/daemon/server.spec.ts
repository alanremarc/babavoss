// Integration specs for SurfaceDaemon HTTP routing, asset serving, and Worker headless execution

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { packSkill, SurfaceDaemon, WorkerHeadlessRuntime } from "../../src/daemon/index.ts"

const tempDirs: string[] = []
const daemons: SurfaceDaemon[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("SurfaceDaemon", () => {
  it("serves launcher, *.localhost assets with proper MIME/404/COOP-COEP, and executes headless worker sandbox", async () => {
    const home = await makeTempDir("surface-d-home-")
    const project = await makeTempDir("surface-d-proj-")
    const skillDir = join(project, "skills", "probe")
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "probe",
        version: "0.1.0",
        description: "Sandbox probe skill",
        entry: "./surface.ts",
        dist: "./dist",
        coopCoep: true,
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "surface.ts"),
      `let state = { count: 0 };
const sandboxReport = {
  headless: Boolean(window.__SURFACE_HEADLESS),
  bunType: typeof Bun,
  processType: typeof process,
  globalBunType: typeof globalThis.Bun,
};
window.__surface = {
  view(route) {
    return {
      route,
      title: "Probe",
      facts: { count: state.count, sandbox: sandboxReport },
      handles: [{ name: "bump", description: "Increment count" }],
    };
  },
  act(handle) {
    if (handle !== "bump") return { ok: false, status: 422, reason: "bad handle" };
    state.count += 1;
    return { ok: true, summary: "bumped" };
  },
  dump() { return { count: state.count }; },
  load(snap) { if (snap && typeof snap.count === "number") state.count = snap.count; },
};
`,
      "utf8",
    )
    await packSkill(skillDir)
    // Add a fake wasm asset to dist to test application/wasm MIME type
    await writeFile(join(skillDir, "dist", "engine.wasm"), new Uint8Array([0x00, 0x61, 0x73, 0x6d]))

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    expect(info.port).toBeGreaterThan(0)

    // 1. Launcher HTML
    const launcherRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `localhost:${info.port}` },
    })
    expect(launcherRes.status).toBe(200)
    const launcherHtml = await launcherRes.text()
    expect(launcherHtml).toContain("probe")
    expect(launcherHtml).toContain(`http://probe.main.localhost:${info.port}/`)

    // 2. Fallback /__open redirect
    const redirectRes = await fetch(`http://127.0.0.1:${info.port}/__open/main/probe`, {
      redirect: "manual",
    })
    expect(redirectRes.status).toBe(302)
    expect(redirectRes.headers.get("location")).toBe(`http://probe.main.localhost:${info.port}/`)

    // 3. Skill subdomain asset serving + bootstrap injection + COOP/COEP + WASM MIME + real 404
    const indexRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `probe.main.localhost:${info.port}` },
    })
    expect(indexRes.status).toBe(200)
    expect(indexRes.headers.get("cross-origin-opener-policy")).toBe("same-origin")
    expect(indexRes.headers.get("cross-origin-embedder-policy")).toBe("require-corp")
    expect(indexRes.headers.get("x-surface-launch-token")).toBeTruthy()
    const indexHtml = await indexRes.text()
    expect(indexHtml).toContain("__SURFACE_RPC_URL")

    const wasmRes = await fetch(`http://127.0.0.1:${info.port}/engine.wasm`, {
      headers: { host: `probe.main.localhost:${info.port}` },
    })
    expect(wasmRes.status).toBe(200)
    expect(wasmRes.headers.get("content-type")).toBe("application/wasm")

    const missingRes = await fetch(`http://127.0.0.1:${info.port}/does-not-exist.js`, {
      headers: { host: `probe.main.localhost:${info.port}` },
    })
    expect(missingRes.status).toBe(404)

    // 4. Unauthenticated /__api returns 401
    const unauth = await fetch(`http://127.0.0.1:${info.port}/__api/status`)
    expect(unauth.status).toBe(401)

    // 5. Cold CLI view boots isolated Worker sandbox with zero Bun/process globals
    const viewRes = await daemon.performView({
      session: "main",
      skill: "probe",
      route: "/",
      projectDir: project,
    })
    expect(viewRes.result.kind).toBe("full")
    if (viewRes.result.kind === "full") {
      expect(viewRes.result.view.facts.sandbox).toEqual({
        headless: true,
        bunType: "undefined",
        processType: "undefined",
        globalBunType: "undefined",
      })
    }

    // 6. Act mutates state and checkpoints save.json
    const actRes = await daemon.performAct({
      session: "main",
      skill: "probe",
      handle: "bump",
      gen: 0,
      projectDir: project,
    })
    expect(actRes.ok).toBe(true)
    if (actRes.ok) {
      expect(actRes.gen).toBe(1)
    }
  })
})
