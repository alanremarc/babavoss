// Builders of wire objects for the HUD specs

import type { AuditEvent, SessionSummary, SkillSummary, WorkdirInfo } from "../../hud/contracts/index.ts"

export function sessionOf(name: string, fields: Partial<SessionSummary> = {}): SessionSummary {
  return {
    sessionId: `id-${name}`,
    name,
    title: "",
    skill: "canvas",
    schema: "canvas/1",
    hash: "abc",
    status: "active",
    viewers: 0,
    gen: 1,
    route: "/",
    workdir: "/work/app",
    url: `http://127.0.0.1:1/${name}`,
    screenUrl: `/__screen/id-${name}/`,
    canUndo: false,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...fields,
  }
}

export function skillOf(name: string, fields: Partial<SkillSummary> = {}): SkillSummary {
  return {
    name,
    description: `The ${name} skill`,
    schemas: [`${name}/1`],
    hash: "abc",
    distDir: `/dist/${name}`,
    hasScreen: true,
    local: true,
    ...fields,
  }
}

export function workdirOf(path: string, fields: Partial<WorkdirInfo> = {}): WorkdirInfo {
  return { path, name: path.slice(path.lastIndexOf("/") + 1), displayPath: path, ...fields }
}

export function eventOf(fields: Partial<AuditEvent> & Pick<AuditEvent, "kind">): AuditEvent {
  return { id: 1, ts: "2026-01-01T00:00:00Z", sessionId: "id-kizi", sessionName: "kizi", skill: "canvas", ...fields }
}
