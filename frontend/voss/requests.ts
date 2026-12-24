// Every request Studio sends to the voss, one function each

import type {
  ApiAnswerCallRequest,
  ApiAuditResponse,
  ApiAuditSettingsPatchRequest,
  ApiAvatarBabaResponse,
  ApiBabasResponse,
  ApiCloseBabaResponse,
  ApiFoldersResponse,
  ApiGiveResponse,
  ApiHeldCallsResponse,
  ApiOpenBabaResponse,
  ApiPlaceResponse,
  ApiReloadBabaResponse,
  ApiRenameBabaRequest,
  ApiRenameBabaResponse,
  ApiResetBabaResponse,
  ApiRestartResponse,
  ApiServiceActionResponse,
  ApiSkillsResponse,
  ApiSkillSummary,
  ApiStatusResponse,
  ApiUndoResponse,
  SettingsSnapshot,
  SkillDetailView,
  SkillsView,
  SkillSummary,
  StudioSettingKey,
  StudioSettings,
  StudioSettingsPatch,
} from "../../sdk/contracts/index.ts"
import type { VossApi } from "./connection.ts"

/** What the voss answers when it can also refuse. */
type Refusable<T> = T & { readonly error?: { readonly message: string } }

/** Requests that act on this computer say that a person asked for them. */
const BY_PERSON = { "x-baba-consent": "user-confirmed" }

/** The folder a request is about. Without one the voss takes the folder it was started in. */
const about = (folder: string | null): string => (folder ? `homeDir=${encodeURIComponent(folder)}` : "")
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

/** Null when the answer is not a snapshot of the settings. */
export async function readSettings(api: VossApi): Promise<SettingsSnapshot | null> {
  const res = await api<SettingsSnapshot & { readonly error?: unknown }>("/__api/settings")

  return res && !res.error && res.effective ? res : null
}

// Folders, and what a typed path leads to

/** The folders that babas point at and the worktrees beside them, and `folder` even when no baba points at it. */
export const listFolders = (api: VossApi, folder: string | null): Promise<ApiFoldersResponse> => ask(api, `/__api/folders?${about(folder)}`, {})

/** What a skill can offer in one folder. */
export interface FolderSkills {
  readonly skills: readonly ApiSkillSummary[]
  readonly promptware: readonly SkillSummary[]
}

export async function readFolderSkills(api: VossApi, folder: string): Promise<FolderSkills> {
  const [firmware, promptware] = await Promise.all([
    ask<ApiSkillsResponse>(api, `/__api/skills?${about(folder)}&scope=home`, {}),
    ask<SkillsView>(api, `/__api/promptware?${about(folder)}&scope=home`, {}),
  ])

  return { skills: firmware.skills, promptware: promptware.skills }
}

/** What a typed path leads to. Throws the voss's reason when that is neither a folder nor firmware. */
export const readPlace = (api: VossApi, path: string, folder: string | null): Promise<ApiPlaceResponse> =>
  ask(api, `/__api/place?path=${encodeURIComponent(path)}&${about(folder)}`, {})

// Babas

/** Every baba of the voss, those asleep too. */
export const listBabas = (api: VossApi): Promise<ApiBabasResponse> => ask(api, "/__api/babas?all=1&peek=1", {})

export const openBaba = (api: VossApi, skill: string, babaId: string): Promise<ApiOpenBabaResponse> =>
  ask(api, "/__api/babas", send("POST", { skill, babaId }))

/** Makes a baba that points at the folder. */
export const newBaba = (api: VossApi, skill: string, folder: string): Promise<ApiOpenBabaResponse> =>
  ask(api, "/__api/babas", send("POST", { skill, homeDir: folder }))

/** Makes a baba that points at the folder, from a firmware file. */
export const giveFile = (api: VossApi, file: string, folder: string): Promise<ApiGiveResponse> =>
  ask(api, "/__api/give", send("POST", { file, homeDir: folder }))

export const closeBaba = (api: VossApi, babaId: string): Promise<ApiCloseBabaResponse> => ask(api, `${babaUrl(babaId)}/close`, send("POST", {}))

export const deleteBaba = (api: VossApi, babaId: string): Promise<object> => ask(api, babaUrl(babaId), { method: "DELETE" })

export const resetBaba = (api: VossApi, babaId: string): Promise<ApiResetBabaResponse> => ask(api, `${babaUrl(babaId)}/reset`, send("POST", {}))

export const undoBaba = (api: VossApi, babaId: string): Promise<ApiUndoResponse> => ask(api, `${babaUrl(babaId)}/undo`, send("POST", {}))

export const reloadBaba = (api: VossApi, babaId: string): Promise<ApiReloadBabaResponse> =>
  ask(api, `${babaUrl(babaId)}/reload`, send("POST", {}))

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
export const previewSettings = (api: VossApi, patch: StudioSettingsPatch): Promise<StudioSettings> =>
  api("/__api/settings/preview", send("POST", patch))

export const saveSettings = (
  api: VossApi,
  patch: StudioSettingsPatch,
  resetKeys?: readonly StudioSettingKey[],
): Promise<SettingsSnapshot> =>
  api("/__api/settings", send("PATCH", { ...patch, ...(resetKeys !== undefined ? { resetKeys } : {}) }))

// The audit, and a skill's promptware

/** The record of the voss. `folder` and `skill` each narrow it. */
export function readAudit(api: VossApi, folder: string | null, skill?: string): Promise<ApiAuditResponse> {
  const params = new URLSearchParams({ ...(skill ? { skill } : {}), ...(folder ? { homeDir: folder } : {}) })

  return api(`/__api/audit?${params}`)
}

export const saveAuditSettings = (api: VossApi, patch: ApiAuditSettingsPatchRequest): Promise<unknown> =>
  api("/__api/audit/settings", send("PATCH", patch))

/** Null when the folder has no such skill. */
export async function readSkill(api: VossApi, folder: string | null, skill: string): Promise<SkillDetailView | null> {
  const res = await api<SkillDetailView>(`/__api/promptware/${encodeURIComponent(skill)}?${about(folder)}&scope=home`)

  return res && "slug" in res ? res : null
}
