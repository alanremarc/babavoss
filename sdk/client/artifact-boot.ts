// Boot script of a built artifact: installs the bridge globals before ui.js runs, follows Claude's theme, and reports connection trouble

import type { SurfaceBootstrapEnv } from "../contracts/index.ts"
import { createArtifactBridge, type ArtifactConnection, type ArtifactTool } from "./artifact.ts"

interface ClaudeMcp {
  callTool(
    server: string,
    tool: ArtifactTool,
    input: Record<string, unknown>,
    options: { cache: false },
  ): Promise<{ payload?: unknown }>
}

type ArtifactWindow = typeof globalThis &
  SurfaceBootstrapEnv & {
    claude?: { use(name: "mcp"): Promise<ClaudeMcp | null> }
    __surfaceBridge?: unknown
    __SURFACE_PAGE_ID?: string
  }

const scope = window as unknown as ArtifactWindow
const root = document.documentElement
const server = root.dataset.babaServer ?? ""
const pageId = root.dataset.babaPage ?? ""

const systemDark = matchMedia("(prefers-color-scheme: dark)")

function followTheme(): void {
  const chosen = root.dataset.theme
  const dark = chosen === "dark" || (chosen !== "light" && systemDark.matches)
  root.classList.toggle("dark", dark)
  root.classList.toggle("light", !dark)
  root.style.colorScheme = dark ? "dark" : "light"
}

followTheme()
systemDark.addEventListener("change", followTheme)
new MutationObserver(followTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] })

function adviceFor(code: string, message: string): string {
  const local = server.startsWith("host:")

  switch (code) {
    case "no_mcp":
    case "server_not_connected":
      return local
        ? "Can't reach BabaVoss. Open this page in the Claude desktop app on the computer where BabaVoss is set up."
        : "Can't reach BabaVoss. Check that its connector is added in Claude and that your computer is on."
    case "needs_reauth":
      return "The BabaVoss connector needs you to sign in again in Claude's settings."
    case "not_granted":
    case "consent_required":
    case "approval_required":
      return "Claude hasn't been allowed to use BabaVoss on this page. Reload the page and choose Allow."
    case "tool_error":
      return `BabaVoss reported a problem: ${message}`
    default:
      return `Lost the connection to BabaVoss (${code}). Trying again.`
  }
}

const notice = document.createElement("div")
notice.setAttribute("role", "status")
notice.hidden = true
notice.style.cssText =
  "position:fixed;inset:auto 0 0;z-index:9999;padding:10px 16px;font:14px/1.4 system-ui,sans-serif;background:#7a2e0e;color:#fff"

function showConnection(connection: ArtifactConnection): void {
  if (connection.state === "connecting") {
    return
  }
  notice.hidden = connection.state === "live"
  if (connection.state === "lost") {
    notice.textContent = adviceFor(connection.code, connection.message)
  }
}

const mcpReady: Promise<ClaudeMcp | null> = scope.claude ? scope.claude.use("mcp") : Promise.resolve(null)

const bridge = createArtifactBridge({
  pageId,
  onConnection: showConnection,
  call: async (tool, input) => {
    const mcp = await mcpReady

    if (!mcp) {
      throw Object.assign(new Error("Claude's connector access is unavailable in this view"), { code: "no_mcp" })
    }

    return (await mcp.callTool(server, tool, input, { cache: false })).payload
  },
})

scope.__SURFACE_HEADLESS = false
scope.__SURFACE_PAGE_ID = pageId
scope.__surfaceBridge = bridge
scope.__surfaceHost = bridge.host

document.addEventListener("DOMContentLoaded", () => document.body.append(notice))
