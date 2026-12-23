// Every request Studio sends to the voss, one function each

import type {
  ApiAnswerCallRequest,
  ApiAuditResponse,
  ApiAuditSettingsPatchRequest,
  ApiAvatarBabaResponse,
  ApiBabasResponse,
  ApiBabaSummary,
  ApiCloseBabaResponse,
  ApiFsBrowseResponse,
  ApiFsDiscoverResponse,
  ApiFsPickResponse,
  ApiHeldCallsResponse,
  ApiHomesResponse,
  ApiHomeSummary,
  ApiOpenBabaResponse,
  ApiReloadBabaResponse,
  ApiRenameBabaRequest,
  ApiRenameBabaResponse,
  ApiResetBabaResponse,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ApiUndoResetResponse,
  ConfigLayer,
  LayeredSettingsSnapshot,
  SkillDetailView,
  SkillsView,
  StudioSettings,
  StudioSettingsPatch,
} from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"

/** What the voss answers when it can also refuse. */
type Refusable<T> = T & { readonly error?: { readonly message: string } }

/** Requests that act on this computer say that a person asked for them. */
const BY_PERSON = { "x-baba-consent": "user-confirmed" }

const inHome = (slug: string): string => `home=${encodeURIComponent(slug)}`
const babaUrl = (babaId: string): string => `/__api/babas/${encodeURIComponent(babaId)}`
const send = (method: "POST" | "PATCH", body: object): RequestInit => ({ method, body: JSON.stringify(body) })

/** Sends a request, and throws the voss's own reason when it refuses. */
async function ask<T extends object>(api: VossApi, path: string, init: RequestInit): Promise<T> {
  const res = await api<Refusable<T>>(path, init)
  if (res.error) {
    throw new Error(res.error.message)
  }

  return res
}

// The voss itself

/** Null when the answer is not a status. */
export async function readStatus(api: VossApi): Promise<ApiStatusResponse | null> {
  const res = await api<ApiStatusResponse & { readonly error?: unknown }>("/__api/status")

  return res && typeof res === "object" && !("error" in res) && res.service && res.health ? res : null
}

export const changeService = (api: VossApi, action: "install" | "remove"): Promise<ApiServiceActionResponse> =>
  ask(api, `/__api/service/${action}`, { method: "POST", headers: BY_PERSON })

export const restart = (api: VossApi): Promise<ApiRestartResponse> => ask(api, "/__api/restart", { method: "POST" })

// Homes, and the folders that can become one

/** What a tab shows of its home. Whatever the voss did not answer is left out. */
interface HomeAnswer {
  /** Absent when the home was removed. */
  readonly home?: ApiHomeSummary
  readonly skills?: readonly ApiSkillSummary[]
  readonly promptware?: SkillsView
  readonly babas?: readonly ApiBabaSummary[]
  readonly status: ApiStatusResponse | null
  readonly settings?: LayeredSettingsSnapshot
}

export async function readHome(api: VossApi, slug: string): Promise<HomeAnswer> {
  const [homes, skills, promptware, babas, status, settings] = await Promise.all([
    api<ApiHomesResponse>(`/__api/homes?${inHome(slug)}`),
    api<ApiSkillsResponse>(`/__api/skills?${inHome(slug)}&scope=home`),
    api<SkillsView & { readonly error?: unknown }>(`/__api/promptware?${inHome(slug)}&scope=home`),
    api<ApiBabasResponse>(`/__api/babas?all=1&peek=1&${inHome(slug)}`),
    readStatus(api),
    api<LayeredSettingsSnapshot>(`/__api/settings?${inHome(slug)}`),
  ])

  return {
    ...(homes?.homes?.[0] ? { home: homes.homes[0] } : {}),
    ...(Array.isArray(skills?.skills) ? { skills: skills.skills } : {}),
    ...(promptware && typeof promptware === "object" && !("error" in promptware) && Array.isArray(promptware.skills) ? { promptware } : {}),
    ...(Array.isArray(babas?.babas) ? { babas: babas.babas } : {}),
    status,
    ...(settings && typeof settings === "object" && !("error" in settings) && settings.effective ? { settings } : {}),
  }
}

export const listHomes = (api: VossApi): Promise<ApiHomesResponse> => api("/__api/homes")

/** The babas awake in every home. */
export const listAwakeBabas = (api: VossApi): Promise<ApiBabasResponse> => api("/__api/babas?peek=1")

export const addHome = (api: VossApi, path: string, name?: string): Promise<ApiHomeSummary> =>
  api("/__api/homes", send("POST", { path, ...(name ? { name } : {}) }))

export const removeHome = (api: VossApi, slug: string): Promise<unknown> =>
  api(`/__api/homes/${encodeURIComponent(slug)}`, { method: "DELETE" })

/** Folders on this computer that look like homes. */
export const discoverFolders = (api: VossApi): Promise<ApiFsDiscoverResponse> => api("/__api/fs/discover")

export const browseFolder = (api: VossApi, path: string): Promise<ApiFsBrowseResponse> =>
  api(`/__api/fs/browse?path=${encodeURIComponent(path)}`)

/** Opens this computer's own folder dialog. */
export const pickFolder = (api: VossApi): Promise<ApiFsPickResponse> =>
  api("/__api/fs/pick", { method: "POST", headers: BY_PERSON, body: "{}" })

// Babas

/** Opens the baba named by `babaId`, or a new one. */
export const openBaba = (api: VossApi, slug: string, skill: string, babaId?: string): Promise<ApiOpenBabaResponse> =>
  ask(api, "/__api/babas", send("POST", { skill, ...(babaId ? { babaId } : {}), home: slug }))

export const closeBaba = (api: VossApi, slug: string, babaId: string): Promise<ApiCloseBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/close`, send("POST", { home: slug }))

export const deleteBaba = (api: VossApi, babaId: string): Promise<object> => ask(api, babaUrl(babaId), { method: "DELETE" })

export const resetBaba = (api: VossApi, slug: string, babaId: string): Promise<ApiResetBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/reset`, send("POST", { home: slug }))

export const undoReset = (api: VossApi, slug: string, babaId: string): Promise<ApiUndoResetResponse> =>
  ask(api, `${babaUrl(babaId)}/undo`, send("POST", { home: slug }))

export const reloadBaba = (api: VossApi, slug: string, babaId: string): Promise<ApiReloadBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/reload`, send("POST", { home: slug }))

export const redrawBaba = (api: VossApi, babaId: string): Promise<ApiAvatarBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/avatar`, send("POST", {}))

export const renameBaba = (api: VossApi, babaId: string, body: ApiRenameBabaRequest): Promise<ApiRenameBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/rename`, send("POST", body))

// Host calls that wait for the person

export const listHeldCalls = (api: VossApi): Promise<ApiHeldCallsResponse> => api("/__api/calls")

export const answerCall = (api: VossApi, callId: string, approve: boolean): Promise<Refusable<ApiHeldCallsResponse>> => {
  const body: ApiAnswerCallRequest = { approve }

  return api(`/__api/calls/${encodeURIComponent(callId)}`, send("POST", body))
}

// Settings

/** Shows a change in every open screen without saving it. */
export const previewSettings = (api: VossApi, slug: string, patch: StudioSettingsPatch): Promise<StudioSettings> =>
  api("/__api/settings/preview", send("POST", { ...patch, home: slug }))

export const saveSettings = (
  api: VossApi,
  slug: string,
  layer: ConfigLayer,
  patch: StudioSettingsPatch,
  resetKeys?: readonly string[],
): Promise<LayeredSettingsSnapshot> =>
  api("/__api/settings", send("PATCH", { ...patch, layer, home: slug, ...(resetKeys !== undefined ? { resetKeys } : {}) }))

// The audit, and a skill's promptware

/** The record of one home, or with `slug` null of every home; `skill` narrows it to one skill. */
export function readAudit(api: VossApi, slug: string | null, skill?: string): Promise<ApiAuditResponse> {
  const params = new URLSearchParams({
    ...(skill ? { skill } : {}),
    ...(slug === null ? { scope: "all" } : { home: slug, scope: "home" }),
  })

  return api(`/__api/audit?${params}`)
}

export const saveAuditSettings = (api: VossApi, patch: ApiAuditSettingsPatchRequest): Promise<unknown> =>
  api("/__api/audit/settings", send("PATCH", patch))

/** Null when the home has no such skill. */
export async function readSkill(api: VossApi, slug: string, skill: string): Promise<SkillDetailView | null> {
  const res = await api<SkillDetailView>(`/__api/promptware/${encodeURIComponent(skill)}?${inHome(slug)}&scope=home`)

  return res && "slug" in res ? res : null
}
