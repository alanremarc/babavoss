// End-to-end spec of the surfaces: type declarations, plain HTTP, the HUD, the sandboxed screen, and the installer

import { afterAll, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import type {
  ActResponse,
  HudBootstrap,
  SessionSummary,
  SSEViewChangeEvent,
  ViewResponse,
} from "../../hud/contracts/index.ts"
import { BINARY, BUILT_SKILLS, REPO_ROOT, SPEC_TIMEOUT_MS, useHosts } from "./support.ts"
import type { Host } from "./support.ts"

setDefaultTimeout(SPEC_TIMEOUT_MS)

const makeHost = useHosts()

/** Reads the value that the daemon wrote into a page as `<global> = {...};`. */
function injected<T>(page: string, global: string): T {
  const start = page.indexOf(`<script>${global} = `)
  const end = page.indexOf("};", start)

  if (start < 0 || end < 0) {
    throw new Error(`the page sets no ${global}`)
  }

  return JSON.parse(page.slice(start + `<script>${global} = `.length, end + 1)) as T
}

describe("babavoss types", () => {
  it("prints the declarations that the repository has", async () => {
    const host = await makeHost()
    const printed = await host.ok("types")

    expect(printed).toBe(await readFile(join(REPO_ROOT, "host", "internal", "ports", "babavoss.d.ts"), "utf8"))
    expect(printed).toBe(await readFile(join(REPO_ROOT, "examples", "canvas", "babavoss.d.ts"), "utf8"))
    expect(printed).toBe(await readFile(join(REPO_ROOT, "skills", "skill-writer", "babavoss.d.ts"), "utf8"))
    expect(await host.info()).toBeNull()
  })
})

describe("the pages of a session", () => {
  let host: Host
  let session: SessionSummary

  beforeEach(async () => {
    host = await makeHost({ distDir: BUILT_SKILLS })
    session = await host.json<SessionSummary>("new", "canvas", "--name", "kizi")
    await host.ok("kizi", "add", "title=Speed")
  })

  it("answer plain HTTP with the text an agent reads", async () => {
    const response = await host.fetch("/__api/sessions/kizi/view", { headers: { Accept: "text/plain" } })

    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toStartWith("text/plain")
    expect(response.headers.get("X-Babavoss-Gen")).toBe("1")
    expect(`[gen 1]\n${await response.text()}`).toBe(await host.ok("kizi"))

    const missing = await host.fetch("/__api/sessions/nobody/view", { headers: { Accept: "text/plain" } })
    expect(missing.status).toBe(404)
    expect(await missing.text()).toStartWith("E_NOT_FOUND: ")
  })

  it("carry the HUD, whose files are in the binary", async () => {
    const { port, token } = (await host.info())!

    for (const path of ["/", "/kizi", "/-/audit", "/-/settings"]) {
      const response = await host.fetch(path)
      const page = await response.text()

      expect(response.status).toBe(200)
      expect(response.headers.get("Content-Type")).toStartWith("text/html")
      expect(page).toContain('src="/__hud/main.js"')
      expect(page).toContain('href="/__hud/styles.css"')
      expect(injected<HudBootstrap>(page, "window.__BABAVOSS_HUD__")).toMatchObject({
        port,
        token,
        ...(path === "/kizi" ? { initialWorkdir: host.workdir } : {}),
      })
    }
    for (const [path, type] of [
      ["/__hud/main.js", "text/javascript"],
      ["/__hud/styles.css", "text/css"],
    ] as const) {
      const response = await host.fetch(path)

      expect(response.status).toBe(200)
      expect(response.headers.get("Content-Type")).toStartWith(type)
      expect((await response.text()).length).toBeGreaterThan(1000)
    }
    expect((await host.fetch("/__hud/nothing.js")).status).toBe(404)
  })

  it("show the screen in a sandbox, with a token for its own session only", async () => {
    const other = await host.json<SessionSummary>("new", "canvas", "--name", "other")
    const response = await host.fetch(`/__screen/${session.sessionId}/`)
    const page = await response.text()

    expect(response.status).toBe(200)
    const policy = response.headers.get("Content-Security-Policy") ?? ""
    expect(policy).toStartWith("sandbox ")
    expect(policy).toContain("allow-scripts")
    expect(policy).not.toContain("allow-same-origin")
    expect(page).toContain("__babavossScreen")
    expect(page).toContain("babavoss:home")
    expect(page.indexOf("__babavossScreen")).toBeLessThan(page.indexOf("./ui.js"))
    expect(page).not.toContain((await host.info())!.token)
    expect(
      (await host.fetch(`/__screen/${session.sessionId}/ui.js`, { headers: { Origin: "null" } })).headers.get(
        "Access-Control-Allow-Origin"
      )
    ).toBe("*")

    const { screenToken, sessionId, gen } = injected<{ screenToken: string; sessionId: string; gen: number }>(
      page,
      "window.__BABAVOSS_SCREEN__"
    )
    expect({ sessionId, gen }).toEqual({ sessionId: session.sessionId, gen: 1 })
    const headers = { Origin: "null", Authorization: `Bearer ${screenToken}`, "Content-Type": "application/json" }
    const api = `/__api/sessions/${sessionId}`

    const allowed = await host.fetch(`${api}/act`, {
      method: "OPTIONS",
      headers: { Origin: "null", "Access-Control-Request-Method": "POST" },
    })
    expect(allowed.status).toBe(204)
    expect(allowed.headers.get("Access-Control-Allow-Headers")).toContain("Authorization")

    const view = await host.fetch(`${api}/view`, { headers })
    expect(view.status).toBe(200)
    expect(view.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(((await view.json()) as ViewResponse).gen).toBe(1)

    // An EventSource sends no header, so its token is in the address.
    const stream = await host.stream(`${api}/events?viewer=1&screenToken=${screenToken}`, { Origin: "null" })
    expect((await stream.find<SSEViewChangeEvent>("view_change")).gen).toBe(1)
    expect((await host.json<ViewResponse>("kizi")).session.viewers).toBe(1)

    const act = await host.fetch(`${api}/act`, {
      method: "POST",
      headers,
      body: JSON.stringify({ action: "add", payload: { title: "ByHand" } }),
    })
    expect(act.status).toBe(200)
    expect((await act.json()) as ActResponse).toMatchObject({ ok: true, gen: 2 })
    expect((await stream.find<SSEViewChangeEvent>("view_change")).gen).toBe(2)
    stream.close()
    expect(await host.ok("audit", "--session", "kizi", "--kind", "act", "--limit", "1")).toContain("person")

    for (const path of [
      "/__api/sessions",
      "/__api/audit/events",
      "/__api/settings",
      `${api}/export`,
      `/__api/sessions/${other.sessionId}/view`,
    ]) {
      expect([path, (await host.fetch(path, { headers })).status]).toEqual([path, 401])
    }
    expect((await host.fetch(`${api}/view`, { headers: { Origin: "null" } })).status).toBe(401)
  })
})

describe("site/install.sh", () => {
  const file = `babavoss-${process.platform}-${process.arch === "x64" ? "amd64" : "arm64"}`
  let releases: ReturnType<typeof Bun.serve>

  /** Serves the built binary as two releases: a good one, and one whose binary is not what its checksums say. */
  beforeAll(async () => {
    const good = new Uint8Array(await readFile(BINARY))
    const checksums = `${"0".repeat(64)}  babavoss-other-os\n${new Bun.CryptoHasher("sha256").update(good).digest("hex")}  ${file}\n`

    releases = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        switch (new URL(request.url).pathname) {
          case `/good/${file}`:
            return new Response(good)
          case `/tampered/${file}`:
            return new Response("#!/bin/sh\necho not babavoss\n")
          case "/good/checksums.txt":
          case "/tampered/checksums.txt":
            return new Response(checksums)
          default:
            return new Response("nothing here", { status: 404 })
        }
      },
    })
  })
  afterAll(() => releases.stop(true))

  async function install(host: Host, release: string) {
    const child = Bun.spawn(["sh", join(REPO_ROOT, "site", "install.sh"), "--no-service"], {
      cwd: host.workdir,
      env: {
        ...host.env,
        BABAVOSS_RELEASE_URL: `http://127.0.0.1:${releases.port}/${release}`,
        BABAVOSS_INSTALL_DIR: join(host.root, "bin"),
      },
      stdout: "pipe",
      stderr: "pipe",
    })
    const [code, out, err] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])

    return { code, out, err }
  }

  it("installs a binary that runs", async () => {
    const host = await makeHost()
    const { code, out, err } = await install(host, "good")

    expect({ code, err }).toEqual({ code: 0, err: "" })
    expect(out).toContain(`Installed ${join(host.root, "bin", "babavoss")}`)
    expect(out).toContain("babavoss service install")
    expect(await readdir(join(host.root, "bin"))).toEqual(["babavoss"])
    const version = Bun.spawnSync([join(host.root, "bin", "babavoss"), "version"], { env: { ...host.env } })
    expect(version.stdout.toString()).toBe(await host.ok("version"))
    expect(existsSync(join(host.env.HOME!, ".config"))).toBe(false)
    expect(existsSync(join(host.env.HOME!, "Library"))).toBe(false)
  })

  it("installs nothing when the download is not what was released, and leaves what is there", async () => {
    const host = await makeHost()
    const bin = join(host.root, "bin")

    const refused = await install(host, "tampered")
    expect(refused.code).toBe(1)
    expect(refused.err).toContain("checksum")
    expect(refused.err).toContain("nothing was installed")
    expect(existsSync(bin)).toBe(false)

    await mkdir(bin)
    await Bun.write(join(bin, "babavoss"), "the one before")
    expect((await install(host, "tampered")).code).toBe(1)
    expect((await install(host, "nowhere")).code).toBe(1)
    expect(await readdir(bin)).toEqual(["babavoss"])
    expect(await readFile(join(bin, "babavoss"), "utf8")).toBe("the one before")
  })
})
