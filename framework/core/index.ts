// The framework SDK entry point for surface logic, specs, discovery, and process supervision.
export { agentActor, agentNameOf, isPerson, type Session } from "./session.ts"
export * from "./surface/index.ts"
export { baseDir, stateDir, modelPorts } from "./state/state.ts"
export { readJsonFile, writeJsonFile } from "./state/json-file.ts"
export { sessionDir } from "./state/session-dir.ts"
export { defineRoot, type RootDefinition } from "./root.ts"
export {
  discoverSkillSurfaces,
  findProject,
  loadProject,
  parseServeCommand,
  readSkillDescription,
  resolveAdhocSurface,
  resolveSourcePath,
  resolveSurfacePackage,
  SKILL_ROOTS,
  SKILL_SURFACE_SUBDIR,
  type LoadedProject,
  type PackageBabaMeta,
  type ProjectLocation,
  type ResolvedSurface,
  type SurfaceScope,
} from "./manifest.ts"
export { diff, tell, whole } from "./present/present.ts"
export * from "./runtime/index.ts"
export { reach as connect } from "./runtime/reach.ts"
