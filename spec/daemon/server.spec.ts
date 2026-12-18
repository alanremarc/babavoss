// Integration specs for Baba Studio Host Daemon: multi-route studio, *.localhost page origins, CSP, live reload, and headless worker sandbox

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

describe("Baba Studio Host Daemon", () => {
  it("serves multi-route studio, <skill>.<pageId>.localhost with CSP/COOP/COEP/WASM, headless sandbox, and live code reload preserving state", async () => {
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
    const makeSource = (versionLabel: string) => `let state = { count: 0 };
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
      title: "Probe ${versionLabel}",
      facts: { count: state.count, version: "${versionLabel}", sandbox: sandboxReport },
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
`
    await writeFile(join(skillDir, "surface.ts"), makeSource("v1"), "utf8")
    await packSkill(skillDir)
    await writeFile(join(skillDir, "dist", "engine.wasm"), new Uint8Array([0x00, 0x61, 0x73, 0x6d]))

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    expect(info.port).toBeGreaterThan(0)

    // 1. Multi-route Baba Studio SPA served on localhost for /, /skills, /permissions, /audit, /settings, /pages/<id>
    for (const route of ["/", "/skills", "/permissions", "/audit", "/settings", "/pages/p-test"]) {
      const studioRes = await fetch(`http://127.0.0.1:${info.port}${route}`, {
        headers: { host: `localhost:${info.port}` },
      })
      expect(studioRes.status).toBe(200)
      const html = await studioRes.text()
      expect(html).toContain("babavoss")
      expect(html).toContain("__BABASTUDIO__")
      expect(html).toContain("/__studio/main.js")
      expect(html).toContain("/__studio/styles.css")
    }

    // 1b. Compiled React + Tailwind v4 studio bundle assets served under /__studio/
    const studioJsRes = await fetch(`http://127.0.0.1:${info.port}/__studio/main.js`, {
      headers: { host: `localhost:${info.port}` },
    })
    expect(studioJsRes.status).toBe(200)
    expect(studioJsRes.headers.get("content-type")).toContain("text/javascript")
    expect((await studioJsRes.text()).length).toBeGreaterThan(1000)

    const studioCssRes = await fetch(`http://127.0.0.1:${info.port}/__studio/styles.css`, {
      headers: { host: `localhost:${info.port}` },
    })
    expect(studioCssRes.status).toBe(200)
    expect(studioCssRes.headers.get("content-type")).toContain("text/css")
    const studioCss = await studioCssRes.text()
    expect(studioCss).toContain("--theme-hue")
    expect(studioCss).toContain("--background")

    const studioMissingRes = await fetch(`http://127.0.0.1:${info.port}/__studio/missing.js`, {
      headers: { host: `localhost:${info.port}` },
    })
    expect(studioMissingRes.status).toBe(404)

    // 1c. Promptware Salience GFM microscope API (/__api/promptware & /__api/promptware/:slug)
    await writeFile(
      join(skillDir, "SKILL.md"),
      `---
name: probe
description: Sandbox probe promptware.
---

# Probe

> Check sandbox invariants live.

## Sandbox Rules

> Keep every headless worker completely isolated.

- **Attend — zero Bun globals:** headless V8 exposes no host globals.
- **Mute — implicit host access:** every capability is gated.
`,
      "utf8",
    )
    const promptListRes = await fetch(`http://127.0.0.1:${info.port}/__api/promptware`, {
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(promptListRes.status).toBe(200)
    const promptList = (await promptListRes.json()) as {
      skills: Array<{ slug: string; hasBaba: boolean; counts: { attend: number; mute: number } }>
    }
    const probeSummary = promptList.skills.find((s) => s.slug === "probe")
    expect(probeSummary?.hasBaba).toBe(true)
    expect((probeSummary?.counts.attend ?? 0) + (probeSummary?.counts.mute ?? 0)).toBeGreaterThanOrEqual(2)

    const promptDetailRes = await fetch(`http://127.0.0.1:${info.port}/__api/promptware/probe`, {
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(promptDetailRes.status).toBe(200)
    const promptDetail = (await promptDetailRes.json()) as { slug: string; framings: unknown[]; files: Array<{ file: string }> }
    expect(promptDetail.slug).toBe("probe")
    expect(promptDetail.framings.length).toBeGreaterThanOrEqual(1)
    expect(promptDetail.files[0]?.file).toBe("SKILL.md")

    // 2. Fallback /__open/<pageId>/<skill> redirect
    const redirectRes = await fetch(`http://127.0.0.1:${info.port}/__open/p-test/probe`, {
      redirect: "manual",
    })
    expect(redirectRes.status).toBe(302)
    expect(redirectRes.headers.get("location")).toBe(`http://probe.p-test.localhost:${info.port}/`)

    // 3. Skill subdomain asset serving + bootstrap injection + frame-ancestors CSP + COOP/COEP + WASM MIME + real 404
    const indexRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `probe.p-test.localhost:${info.port}` },
    })
    expect(indexRes.status).toBe(200)
    expect(indexRes.headers.get("content-security-policy")).toContain(`frame-ancestors http://localhost:${info.port}`)
    expect(indexRes.headers.get("cross-origin-opener-policy")).toBe("same-origin")
    expect(indexRes.headers.get("cross-origin-embedder-policy")).toBe("require-corp")
    expect(indexRes.headers.get("x-surface-launch-token")).toBeTruthy()
    const indexHtml = await indexRes.text()
    expect(indexHtml).toContain("__SURFACE_PAGE_ID")
    expect(indexHtml).not.toContain("__BABASTUDIO__")

    const wasmRes = await fetch(`http://127.0.0.1:${info.port}/engine.wasm`, {
      headers: { host: `probe.p-test.localhost:${info.port}` },
    })
    expect(wasmRes.status).toBe(200)
    expect(wasmRes.headers.get("content-type")).toBe("application/wasm")

    const missingRes = await fetch(`http://127.0.0.1:${info.port}/does-not-exist.js`, {
      headers: { host: `probe.p-test.localhost:${info.port}` },
    })
    expect(missingRes.status).toBe(404)

    // 4. Unauthenticated /__api returns 401
    const unauth = await fetch(`http://127.0.0.1:${info.port}/__api/status`)
    expect(unauth.status).toBe(401)

    // 5. Open headless page by explicit pageId -> isolated Worker sandbox with zero Bun/process globals
    const opened = await daemon.openPage({ skill: "probe", pageId: "p-h1", headless: true, projectDir: project })
    expect(opened.pageId).toBe("p-h1")
    expect(opened.runtime).toBe("headless")

    const viewRes = await daemon.performView({ pageId: "p-h1", route: "/" })
    expect(viewRes.result.kind).toBe("full")
    if (viewRes.result.kind === "full") {
      expect(viewRes.result.view.facts.version).toBe("v1")
      expect(viewRes.result.view.facts.sandbox).toEqual({
        headless: true,
        bunType: "undefined",
        processType: "undefined",
        globalBunType: "undefined",
      })
    }

    // 6. Mutate state (gen 0 -> 1)
    const actRes = await daemon.performAct({ pageId: "p-h1", handle: "bump", gen: 0 })
    expect(actRes.ok).toBe(true)
    if (actRes.ok) {
      expect(actRes.gen).toBe(1)
    }

    // 7. Edit skill source -> host live reload rebuilds bundle and preserves count=1 & gen=1!
    await writeFile(join(skillDir, "surface.ts"), makeSource("v2"), "utf8")
    const reloaded = await daemon.reloadPage({ pageId: "p-h1" })
    expect(reloaded.ok).toBe(true)
    expect(reloaded.gen).toBe(1)

    const afterReload = await daemon.performView({ pageId: "p-h1", route: "/", full: true })
    expect(afterReload.result.kind).toBe("full")
    if (afterReload.result.kind === "full") {
      expect(afterReload.result.view.facts.version).toBe("v2")
      expect(afterReload.result.view.facts.count).toBe(1)
      expect(afterReload.result.gen).toBe(1)
    }
  })

  it("watches skill source files and auto-reloads live pages on code change preserving state", async () => {
    const home = await makeTempDir("surface-w-home-")
    const project = await makeTempDir("surface-w-proj-")
    const skillDir = join(project, "skills", "live")
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "live",
        version: "0.1.0",
        description: "Live reload skill",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const makeSrc = (tag: string) => `let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Live ${tag}", facts: { tag: "${tag}", n }, handles: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "no" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};
`
    await writeFile(join(skillDir, "surface.ts"), makeSrc("rev1"), "utf8")

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: true,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    await daemon.start()

    const opened = await daemon.openPage({ skill: "live", pageId: "p-watch", headless: true, projectDir: project })
    expect(opened.runtime).toBe("headless")
    const acted = await daemon.performAct({ pageId: "p-watch", handle: "inc", gen: 0 })
    expect(acted.ok).toBe(true)

    // Modify surface.ts on disk; SkillWatcher should rebuild & reload preserving n=1
    await writeFile(join(skillDir, "surface.ts"), makeSrc("rev2"), "utf8")

    const deadline = Date.now() + 5_000
    let sawRev2 = false
    let preservedN = -1

    while (Date.now() < deadline) {
      const res = await daemon.performView({ pageId: "p-watch", route: "/", full: true })
      if (res.result.kind === "full" && res.result.view.facts.tag === "rev2") {
        sawRev2 = true
        preservedN = Number(res.result.view.facts.n)
        break
      }
      await new Promise((r) => setTimeout(r, 40))
    }

    expect(sawRev2).toBe(true)
    expect(preservedN).toBe(1)
  })

  it("persists /__api/settings, injects settings into skill HTML, and pushes live appearance_push over WS", async () => {
    const home = await makeTempDir("surface-theme-home-")
    const project = await makeTempDir("surface-theme-proj-")
    const skillDir = join(project, "skills", "themed")
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "themed",
        version: "0.1.0",
        description: "Themed skill",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "surface.ts"),
      `window.__surface = { view: (r) => ({ route: r, title: "Themed", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} }\n`,
      "utf8",
    )
    await packSkill(skillDir)

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()

    // Connect a browser WS to a page
    const pageHtmlRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `themed.p-th1.localhost:${info.port}` },
    })
    expect(pageHtmlRes.status).toBe(200)
    const token = pageHtmlRes.headers.get("x-surface-launch-token")!
    const html = await pageHtmlRes.text()
    expect(html).toContain("applyAppearance")

    const received: Array<{ type: string; settings?: { theme?: string; mode?: string; hue?: number } }> = []
    const ws = new WebSocket(`ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(token)}&skill=themed&pageId=p-th1`)

    await new Promise<void>((resolve, reject) => {
      ws.addEventListener("open", () => {
        ws.send(JSON.stringify({ type: "hello", role: "browser" }))
        resolve()
      }, { once: true })
      ws.addEventListener("error", () => reject(new Error("ws error")), { once: true })
    })
    ws.addEventListener("message", (ev) => {
      received.push(JSON.parse(String(ev.data)) as { type: string; settings?: { theme?: string; mode?: string; hue?: number } })
    })

    // Wait for lease_assigned
    const waitStart = Date.now()
    while (!received.some((m) => m.type === "lease_assigned") && Date.now() - waitStart < 3_000) {
      await new Promise((r) => setTimeout(r, 15))
    }

    // PATCH /__api/settings -> persists and broadcasts appearance_push to connected browser client
    const patchRes = await fetch(`http://127.0.0.1:${info.port}/__api/settings`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${info.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ mode: "dark", theme: "ocean", hue: 235, tint: 22, vivid: 72, side: "right" }),
    })
    expect(patchRes.status).toBe(200)

    const deadline = Date.now() + 3_000
    while (!received.some((m) => m.type === "appearance_push") && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15))
    }

    const push = received.find((m) => m.type === "appearance_push")
    expect(push?.settings?.theme).toBe("ocean")
    expect(push?.settings?.mode).toBe("dark")
    expect(push?.settings?.hue).toBe(235)

    // Subsequent HTML serve injects the updated theme before first paint
    const nextHtml = await (await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `themed.p-th2.localhost:${info.port}` },
    })).text()
    expect(nextHtml).toContain(`"theme":"ocean"`)
    expect(nextHtml).toContain(`"side":"right"`)

    // POST /__api/settings/preview pushes live appearance_push without writing settings.json
    const previewRes = await fetch(`http://127.0.0.1:${info.port}/__api/settings/preview`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${info.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ theme: "dynamic", hue: 145, vivid: 80 }),
    })
    expect(previewRes.status).toBe(200)

    const previewDeadline = Date.now() + 2_000
    while (!received.some((m) => m.type === "appearance_push" && m.settings?.hue === 145) && Date.now() < previewDeadline) {
      await new Promise((r) => setTimeout(r, 15))
    }
    expect(received.some((m) => m.type === "appearance_push" && m.settings?.hue === 145)).toBe(true)
    // Persisted settings.json remains untouched at ocean/235
    const persisted = await daemon.getSettings()
    expect(persisted.theme).toBe("ocean")
    expect(persisted.hue).toBe(235)

    ws.close()
  })

  it("reports host health/service status, gates service install/remove behind consent, and supports restart", async () => {
    const home = await makeTempDir("surface-health-home-")
    const project = await makeTempDir("surface-health-proj-")
    let installed = false
    let restarted = false

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      runMode: "ephemeral",
      onRestart: async () => {
        restarted = true
      },
      serviceManager: {
        async inspect() {
          return {
            supported: true,
            platform: "linux",
            manager: "systemd",
            installed,
            active: installed,
            unitFile: "/tmp/babastudio.service",
            installCommand: "baba service install",
            removeCommand: "baba service remove",
          }
        },
        async install() {
          installed = true

          return {
            unitFile: "/tmp/babastudio.service",
            service: await this.inspect(),
          }
        },
        async remove() {
          installed = false

          return {
            unitFile: "/tmp/babastudio.service",
            service: await this.inspect(),
          }
        },
      },
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()

    const statusRes = await fetch(`http://127.0.0.1:${info.port}/__api/status`, {
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(statusRes.status).toBe(200)
    const status = (await statusRes.json()) as {
      mode: string
      service: { installed: boolean; manager: string }
      health: { status: string; rssBytes: number; heapUsedBytes: number }
    }
    expect(status.mode).toBe("ephemeral")
    expect(status.service.installed).toBe(false)
    expect(status.service.manager).toBe("systemd")
    expect(status.health.status).toBe("healthy")
    expect(status.health.rssBytes).toBeGreaterThan(0)
    expect(status.health.heapUsedBytes).toBeGreaterThan(0)

    // Without explicit human consent header -> 403
    const denied = await fetch(`http://127.0.0.1:${info.port}/__api/service/install`, {
      method: "POST",
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(denied.status).toBe(403)
    expect(installed).toBe(false)

    // With explicit consent header -> installs cleanly
    const okInstall = await fetch(`http://127.0.0.1:${info.port}/__api/service/install`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${info.token}`,
        "x-baba-consent": "user-confirmed",
      },
    })
    expect(okInstall.status).toBe(200)
    expect(installed).toBe(true)

    const okRemove = await fetch(`http://127.0.0.1:${info.port}/__api/service/remove`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${info.token}`,
        "x-baba-consent": "user-confirmed",
      },
    })
    expect(okRemove.status).toBe(200)
    expect(installed).toBe(false)

    const restartRes = await fetch(`http://127.0.0.1:${info.port}/__api/restart`, {
      method: "POST",
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(restartRes.status).toBe(200)
    const deadline = Date.now() + 1_000
    while (!restarted && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 15))
    }
    expect(restarted).toBe(true)
  })

  it("serves multi-project registry (/w/<slug>/skills, /__api/projects, ?project=<slug>) independently across repos", async () => {
    const home = await makeTempDir("surface-mp-home-")
    const projA = await makeTempDir("surface-mp-a-")
    const projB = await makeTempDir("surface-mp-b-")

    const skillADir = join(projA, "skills", "alpha")
    const skillBDir = join(projB, "skills", "beta")
    await mkdir(skillADir, { recursive: true })
    await mkdir(skillBDir, { recursive: true })
    await writeFile(
      join(skillADir, "surface.json"),
      JSON.stringify({ schemaVersion: 1, name: "alpha", version: "0.1.0", description: "Alpha skill", entry: "./surface.ts", dist: "./dist" }),
      "utf8",
    )
    await writeFile(join(skillADir, "surface.ts"), `window.__surface = { view: (r) => ({ route: r, title: "A", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} }\n`, "utf8")
    await writeFile(join(skillADir, "SKILL.md"), "---\nname: alpha\ndescription: Alpha promptware\n---\n# Alpha\n", "utf8")

    await writeFile(
      join(skillBDir, "surface.json"),
      JSON.stringify({ schemaVersion: 1, name: "beta", version: "0.1.0", description: "Beta skill", entry: "./surface.ts", dist: "./dist" }),
      "utf8",
    )
    await writeFile(join(skillBDir, "surface.ts"), `window.__surface = { view: (r) => ({ route: r, title: "B", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} }\n`, "utf8")
    await writeFile(join(skillBDir, "SKILL.md"), "---\nname: beta\ndescription: Beta promptware\n---\n# Beta\n", "utf8")

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: projA,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    const headers = { authorization: `Bearer ${info.token}`, "content-type": "application/json" }

    // Register both projects
    const addA = await (await fetch(`http://127.0.0.1:${info.port}/__api/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: projA, name: "repo-alpha" }),
    })).json() as { slug: string; skillCount: number }
    const addB = await (await fetch(`http://127.0.0.1:${info.port}/__api/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: projB, name: "repo-beta" }),
    })).json() as { slug: string; skillCount: number }

    expect(addA.skillCount).toBe(1)
    expect(addB.skillCount).toBe(1)

    // /__api/skills?project=<slug> isolates each project's skills
    const skillsA = await (await fetch(`http://127.0.0.1:${info.port}/__api/skills?project=${encodeURIComponent(addA.slug)}`, { headers })).json() as { skills: Array<{ name: string }> }
    const skillsB = await (await fetch(`http://127.0.0.1:${info.port}/__api/skills?project=${encodeURIComponent(addB.slug)}`, { headers })).json() as { skills: Array<{ name: string }> }
    expect(skillsA.skills.map((s) => s.name)).toEqual(["alpha"])
    expect(skillsB.skills.map((s) => s.name)).toEqual(["beta"])

    // /__api/promptware?project=<slug>&scope=project isolates strictly project-level promptware (excludes user/home skills)
    const promptB = await (await fetch(`http://127.0.0.1:${info.port}/__api/promptware?project=${encodeURIComponent(addB.slug)}&scope=project`, { headers })).json() as {
      skills: Array<{ slug: string; home: boolean }>
    }
    expect(promptB.skills.map((s) => s.slug)).toEqual(["beta"])
    expect(promptB.skills.every((s) => !s.home)).toBe(true)

    const promptHome = await (await fetch(`http://127.0.0.1:${info.port}/__api/promptware?scope=home`, { headers })).json() as {
      skills: Array<{ slug: string; home: boolean }>
    }
    expect(promptHome.skills.every((s) => s.home)).toBe(true)
    expect(promptHome.skills.some((s) => s.slug === "beta")).toBe(false)

    // /w/<slug>/skills serves the studio SPA
    const spaRes = await fetch(`http://127.0.0.1:${info.port}/w/${encodeURIComponent(addB.slug)}/skills`, {
      headers: { host: `localhost:${info.port}` },
    })
    expect(spaRes.status).toBe(200)
    expect(await spaRes.text()).toContain("__BABASTUDIO__")

    // DELETE /__api/projects/<slug> removes project cleanly
    const delRes = await fetch(`http://127.0.0.1:${info.port}/__api/projects/${encodeURIComponent(addB.slug)}`, {
      method: "DELETE",
      headers,
    })
    expect(delRes.status).toBe(200)
    const listAfter = await (await fetch(`http://127.0.0.1:${info.port}/__api/projects`, { headers })).json() as { projects: Array<{ slug: string }> }
    expect(listAfter.projects.some((p) => p.slug === addB.slug)).toBe(false)

    // Open + close + DELETE /__api/pages/<pageId> permanently kills saved checkpoint
    const openedPage = await daemon.openPage({ skill: "alpha", pageId: "p-kill1", headless: true, projectDir: projA })
    expect(openedPage.pageId).toBe("p-kill1")
    await daemon.performAct({ pageId: "p-kill1", handle: "noop", gen: 0 })
    await daemon.closePage({ pageId: "p-kill1" })
    expect((await daemon.listPages(true, false)).pages.some((p) => p.pageId === "p-kill1")).toBe(true)

    const delPageRes = await fetch(`http://127.0.0.1:${info.port}/__api/pages/p-kill1`, {
      method: "DELETE",
      headers,
    })
    expect(delPageRes.status).toBe(200)
    expect((await daemon.listPages(true, false)).pages.some((p) => p.pageId === "p-kill1")).toBe(false)
  })
})
