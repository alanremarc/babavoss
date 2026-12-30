// Home owns the root and single-segment paths. Only its framing is encoded in the path.
import type { Frame } from "../contracts/sdk.ts"

const projectName = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:@[a-z0-9]+(?:-[a-z0-9]+)*)?$/

/** Before the address of a baba that is the page itself, without the frame of the HUD around it. */
const pagePrefix = "/~"
export const isPage = (path: string) => path.startsWith(pagePrefix + "/")
export const pagePath = (path: string) => pagePrefix + path
/** The address that names the view, however it is shown. */
export const plainPath = (path: string) => (isPage(path) ? path.slice(pagePrefix.length) : path)

export function applicationPath(path: string) {
  return path.startsWith("/") && projectName.test(path.slice(1)) ? "/" : path
}

export function homeAddress(fields: URLSearchParams) {
  const params = new URLSearchParams(fields)
  const settings = params.get("view") === "settings"
  const project = params.get("project")
  if (project && !projectName.test(project)) throw Error("Invalid project")
  const path = settings ? "/settings" : params.has("scope") ? "/personal" : "/" + (project || "")
  if (settings) params.delete("view")
  else {
    params.delete("scope")
    params.delete("project")
  }
  return path + (params.size ? "?" + params : "")
}

export function viewFrame(path: string, search: URLSearchParams): Frame {
  const params = new URLSearchParams(search)
  if (applicationPath(path) === "/") {
    if (path === "/settings") {
      const project = params.get("project")
      if (project && !projectName.test(project)) return { invalid: "project" }
      params.append("view", "settings")
    } else {
      if (params.size) return { invalid: "query" }
      if (path === "/personal") params.set("scope", "personal")
      else if (path !== "/") params.set("project", path.slice(1))
    }
  }
  return Object.fromEntries(
    [...new Set(params.keys())].map((key) => {
      const values = params.getAll(key)
      return [key, values.length === 1 ? values[0]! : values]
    })
  )
}
