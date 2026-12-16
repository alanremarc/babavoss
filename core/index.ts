// Pure Baba SDK entry point: babas, views, actions, routes, stories, standalone serving, session actor helpers, and the
// person's settings file (read, written whole, watched) with the settings' shape, and the package's version.
export { agentNameOf, isPerson, PERSON, ROOT, who, type Session } from "./session.ts"
export * from "./baba/index.ts"
export { readSettings, settingsFile, watchSettings, writeSettings } from "./settings.ts"
export { choiceOf, DEFAULTS, MODES, nameOf, numbersOf, PREFERENCES, settingsOf, type Settings } from "../ui/conventions.ts"
export { PRESETS, type Theme } from "../ui/kit/theme.ts"
/** The babavoss package's own version, as the root skill's baba says it at /settings. */
export { VERSION } from "../host/runtime/update.ts"
