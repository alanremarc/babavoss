// Boot script of a built artifact: installs the bridge globals before ui.js runs, follows Claude's theme, and reports connection trouble

import type { SurfaceBootstrapEnv } from "../contracts/index.ts"
import { createArtifactBridge, type ArtifactConnection, type ArtifactTool, type CallArtifactTool } from "./artifact.ts"
import { createRelayCall, serveRelay, type RelayDb } from "./artifact-relay.ts"

interface ClaudeMcp {
  callTool(
    server: string,
    tool: ArtifactTool,
    input: Record<string, unknown>,
    options: { cache: false },
  ): Promise<{ payload?: unknown }>
}

interface ClaudeDesktop {
  /** Present only in the installed app's own window. */
  readonly fs?: unknown
  readonly install: {
    state(): Promise<"available" | "installed" | "unavailable">
    request(): Promise<string>
    open?(): Promise<string>
  }
}

type ArtifactWindow = typeof globalThis &
  SurfaceBootstrapEnv & {
    claude?: {
      use(name: "mcp"): Promise<ClaudeMcp | null>
      use(name: "desktop"): Promise<ClaudeDesktop | null>
      use(name: "db"): Promise<RelayDb | null>
    }
    __surfaceBridge?: unknown
    __SURFACE_PAGE_ID?: string
  }

const scope = window as unknown as ArtifactWindow
const root = document.documentElement
const server = root.dataset.babaServer ?? ""
const pageId = root.dataset.babaPage ?? ""
const local = server.startsWith("host:")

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
  switch (code) {
    case "no_mcp":
    case "server_not_connected":
      return local
        ? "This view of the page can't reach BabaVoss on your computer. Installed as an app, it can."
        : "Can't reach BabaVoss. Check that its connector is added in Claude and that your computer is on."
    case "needs_reauth":
      return "The BabaVoss connector needs you to sign in again in Claude's settings."
    case "not_granted":
    case "consent_required":
    case "approval_required":
      return "Claude hasn't been allowed to use BabaVoss on this page. Reload the page and choose Allow."
    case "relay_silent":
      return "The BabaVoss app window isn't answering. Open it on your computer and keep it open."
    case "relay_too_large":
      return `${message}.`
    case "tool_error":
      return `BabaVoss reported a problem: ${message}`
    default:
      return `Lost the connection to BabaVoss (${code}). Trying again.`
  }
}

const notice = document.createElement("div")
const noticeText = document.createElement("span")
const noticeButton = document.createElement("button")
notice.setAttribute("role", "status")
notice.hidden = true
notice.style.cssText =
  "position:fixed;inset:auto 0 0;z-index:9999;padding:10px 16px;font:14px/1.4 system-ui,sans-serif;background:#7a2e0e;color:#fff"
noticeButton.hidden = true
noticeButton.style.cssText = "margin-left:12px;padding:6px 12px;border:0;border-radius:6px;font:inherit;background:#fff;color:#7a2e0e"
notice.append(noticeText, noticeButton)

const desktopReady: Promise<ClaudeDesktop | null> = scope.claude ? scope.claude.use("desktop") : Promise.resolve(null)

// Claude gives local servers to an artifact installed as an app, but not to every place that can show the page.
async function offerApp(): Promise<void> {
  const install = (await desktopReady)?.install
  const state = await install?.state()

  if (!install || (state !== "available" && !(state === "installed" && install.open))) {
    return
  }
  noticeButton.textContent = state === "installed" ? "Open app" : "Install as app"
  noticeButton.onclick = () => {
    const done = state === "installed" ? install.open?.() : install.request()
    done?.then(offerApp).catch(console.error)
  }
  noticeButton.hidden = false
}

if (local) {
  void offerApp().catch(console.error)
}

function showConnection(connection: ArtifactConnection): void {
  if (connection.state === "connecting") {
    return
  }
  notice.hidden = connection.state === "live"
  if (connection.state === "lost") {
    noticeText.textContent = adviceFor(connection.code, connection.message)
    notice.title = `${connection.code}: ${connection.message}`
    console.warn("BabaVoss connection", connection.code, connection.message)
  }
}

const mcpReady: Promise<ClaudeMcp | null> = scope.claude ? scope.claude.use("mcp") : Promise.resolve(null)

const callDirectly: CallArtifactTool = async (tool, input) => {
  const mcp = await mcpReady

  if (!mcp) {
    throw Object.assign(new Error("Claude's connector access is unavailable in this view"), { code: "no_mcp" })
  }

  return (await mcp.callTool(server, tool, input, { cache: false })).payload
}

const NO_LOCAL_SERVERS = new Set(["no_mcp", "server_not_connected"])
let relayed: CallArtifactTool | null = null

function whenVisible(): Promise<void> {
  if (!document.hidden) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const check = (): void => {
      if (!document.hidden) {
        document.removeEventListener("visibilitychange", check)
        resolve()
      }
    }
    document.addEventListener("visibilitychange", check)
  })
}

// A view without local servers, such as one pinned in a project, asks the installed app window instead.
const call: CallArtifactTool = async (tool, input) => {
  if (!relayed) {
    try {
      return await callDirectly(tool, input)
    } catch (err) {
      const inApp = Boolean((await desktopReady)?.fs)
      const db = local && !inApp && NO_LOCAL_SERVERS.has((err as { code?: string }).code ?? "") ? await scope.claude?.use("db") : null
      if (!db) {
        throw err
      }
      relayed ??= createRelayCall(db)
    }
  }
  if (tool === "page_wait") {
    // Each relayed wait costs writes, so a hidden view stops asking; its next wait catches up at once.
    await whenVisible()
  }

  return relayed(tool, input)
}

async function answerOtherViews(): Promise<void> {
  if (!local || !(await desktopReady)?.fs) {
    return
  }
  const db = await scope.claude?.use("db")
  if (db) {
    serveRelay({ db, pageId, call: callDirectly })
  }
}

void answerOtherViews().catch(console.error)

const bridge = createArtifactBridge({ pageId, onConnection: showConnection, call })

scope.__SURFACE_HEADLESS = false
scope.__SURFACE_PAGE_ID = pageId
scope.__surfaceBridge = bridge
scope.__surfaceHost = bridge.host

document.addEventListener("DOMContentLoaded", () => document.body.append(notice))
