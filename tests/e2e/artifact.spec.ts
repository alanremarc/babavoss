// End-to-end artifact adapter: artifact bridge -> `baba mcp` -> daemon, sharing one imagine page with the agent's CLI

import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildArtifact } from "../../scripts/build-artifact.ts"
import { createArtifactBridge, type ArtifactBridge, type ArtifactConnection } from "../../sdk/client/artifact.ts"
import type { ApiPagesResponse, ApiPersonViewResponse, AuditEvent, ViewSnapshot } from "../../sdk/contracts/index.ts"
import { REPO_ROOT, runGoBaba, startGoDaemon, type GoDaemonHandle } from "../support/go-daemon.ts"
import { startMcp, type McpTestClient } from "../support/mcp-client.ts"

let home: string
let project: string
let daemon: GoDaemonHandle
let mcp: McpTestClient
const bridges: ArtifactBridge[] = []

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "surface-artifact-home-"))
  project = await mkdtemp(join(tmpdir(), "surface-artifact-proj-"))
  await cp(join(REPO_ROOT, "skills", "imagine"), join(project, "skills", "imagine"), { recursive: true })
  daemon = await startGoDaemon({ home, project })
  mcp = startMcp({ home, project })
})

afterEach(async () => {
  while (bridges.length > 0) {
    bridges.pop()!.close()
  }
  await mcp.stop()
  await daemon.stop()
  await rm(home, { recursive: true, force: true })
  await rm(project, { recursive: true, force: true })
})

function openBridge(onConnection?: (connection: ArtifactConnection) => void): ArtifactBridge {
  const bridge = createArtifactBridge({
    pageId: "imagine",
    retryMs: 20,
    onConnection,
    call: async (tool, input) => {
      const res = await mcp.callTool(tool, input)
      if (res.isError) {
        throw Object.assign(new Error(res.content[0]?.text), { code: "tool_error" })
      }

      return res.structuredContent
    },
  })
  bridges.push(bridge)

  return bridge
}

function nextView(bridge: ArtifactBridge, matches: (gen: number, view: ViewSnapshot) => boolean): Promise<ViewSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no matching view was pushed within 6s")), 6_000)
    const off = bridge.subscribe(({ gen, view }) => {
      if (matches(gen, view)) {
        clearTimeout(timer)
        off()
        resolve(view)
      }
    })
  })
}

const baba = (...args: string[]) => runGoBaba([...args, "--project", project], { home, cwd: project })

describe("artifact adapter", () => {
  it("shares one live page between the artifact and the agent", async () => {
    const bridge = openBridge()
    const first = await bridge.view("/")
    expect(first.gen).toBe(0)
    expect(first.view.handles.map((h) => h.name)).toContain("create_board")

    // The person acts in the artifact: files are written locally, and a stale agent gets a conflict.
    const created = await bridge.act("create_board", { source: "local", name: "arch", title: "Architecture" })
    expect(created.result.ok).toBe(true)
    expect(created.gen).toBe(1)
    expect((await bridge.act("place_near", { id: "host", title: "Host" })).gen).toBe(2)
    expect((await bridge.act("save_board")).result.ok).toBe(true)
    expect(await readFile(join(project, ".local", "canvases", "arch.canvas.json"), "utf8")).toContain('"host"')
    const gen = bridge.gen

    const stale = await baba("imagine", "act", "place_near", "id=vm", "title=VM", "--gen", "0")
    expect(stale.exitCode).toBe(3)

    // The agent acts through the CLI: the artifact hears about it without asking.
    const pushed = nextView(bridge, (g) => g > gen)
    const agent = await baba("imagine", "act", "place_near", "id=vm", "title=VM", "anchor=host", "--gen", String(gen))
    expect(agent.exitCode).toBe(0)
    expect(JSON.stringify((await pushed).facts)).toContain('"vm"')

    const refused = await bridge.act("move_widget", { id: "missing", x: 1, y: 1 })
    expect(refused.result.ok).toBe(false)

    const { data } = await daemon.api<{ events: AuditEvent[] }>("/__api/audit?pageId=" + (await pageId()))
    const acts = data.events.filter((e) => e.kind === "act")
    expect(acts.filter((e) => e.actor === "person").every((e) => e.via === "mcp")).toBe(true)
    expect(acts.filter((e) => e.actor === "person" && e.status === 200)).toHaveLength(3)
    expect(acts.filter((e) => e.actor === "agent").every((e) => e.via === undefined)).toBe(true)
  })

  it("follows a reset and recovers when the daemon restarts on another port", async () => {
    const states: ArtifactConnection["state"][] = []
    const bridge = openBridge((c) => states.push(c.state))
    await bridge.view("/")
    await bridge.act("create_board", { source: "local", name: "arch", title: "Architecture" })

    const emptied = nextView(bridge, (g, view) => g > 1 && !JSON.stringify(view.facts).includes("local/arch"))
    expect((await baba("reset", "imagine")).exitCode).toBe(0)
    await emptied

    const back = nextView(bridge, () => true)
    await daemon.stop()
    daemon = await startGoDaemon({ home, project })
    await back
    expect(states).toContain("lost")
    expect((await bridge.act("create_board", { source: "local", name: "again", title: "Again" })).result.ok).toBe(true)
  })

  it("leaves the agent's notices and diff cursor alone", async () => {
    await baba("open", "imagine", "--headless")
    await baba("imagine", "/")
    const before = await daemon.api<ApiPagesResponse>("/__api/pages")
    expect(before.status).toBe(200)
    await openBridge().view("/")
    expect((await baba("imagine", "/")).stdout).toContain("unchanged")
  })

  it("speaks MCP and keeps callers inside the project it was started for", async () => {
    const init = (await mcp.request("initialize", { protocolVersion: "2025-06-18" })) as { protocolVersion: string }
    expect(init.protocolVersion).toBe("2025-06-18")

    const { tools } = (await mcp.request("tools/list")) as { tools: { name: string; annotations: { readOnlyHint: boolean } }[] }
    expect(tools.map((t) => [t.name, t.annotations.readOnlyHint])).toEqual([
      ["page_view", true],
      ["page_act", false],
      ["page_wait", true],
    ])

    const escape = await mcp.callTool("page_view", { pageId: "imagine", projectDir: "/" })
    expect(escape.isError).toBe(true)
    const missing = await mcp.callTool("page_view", { pageId: "nope" })
    expect(missing.isError).toBe(true)
    expect(missing.content[0]?.text).toContain("not found")
    expect(mcp.request("resources/list")).rejects.toThrow("-32601")
  })
})

describe("artifact build", () => {
  it("reuses the skill's page and refuses to overwrite another folder", async () => {
    const built = await buildArtifact({ skillDir: join(REPO_ROOT, "skills", "imagine"), outDir: join(home, "artifact") })
    expect(built.files).toContain("ui.js")
    expect(built.files).not.toContain("surface.js")
    expect(await readFile(join(built.outDir, "styles.css"), "utf8")).not.toMatch(/url\(["']?\/[^/]/)
    const html = await readFile(join(built.outDir, "index.html"), "utf8")
    expect(html).not.toMatch(/(src|href)="\//)
    // The relay's documents stay the owner's, even if the artifact is shared later.
    expect(built.capabilities.db?.rules).toEqual([{ path: "relay", read: "owner", write: "owner" }])
    expect(built.capabilities.mcp.servers).toEqual([
      { server: "host:babavoss", tools: ["page_view", "page_act", "page_wait"] },
    ])

    await writeFile(join(project, "keep.txt"), "mine")
    expect(buildArtifact({ skillDir: join(REPO_ROOT, "skills", "imagine"), outDir: project })).rejects.toThrow("empty folder")
  })
})

async function pageId(): Promise<string> {
  const res = await mcp.callTool("page_view", { pageId: "imagine" })

  return (res.structuredContent as ApiPersonViewResponse).pageId
}
