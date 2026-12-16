// Pure Baba SDK entry point: babas, views, actions, routes, stories, standalone serving, session actor helpers, and the
// person's settings file (read, written whole, watched) with the settings' shape.
export { agentNameOf, isPerson, PERSON, ROOT, who, type Session } from "./session.ts"
export * from "./baba/index.ts"
export {
  choiceOf,
  DEFAULTS,
  isChoice,
  isMode,
  MODES,
  nameOf,
  numbersOf,
  PREFERENCE_NAMES,
  PREFERENCES,
  PRESETS,
  readSettings,
  settingsFile,
  settingsOf,
  VERSION,
  watchSettings,
  writeSettings,
  type Appearance,
  type Choice,
  type Preference,
  type Preferences,
  type PresetId,
  type Settings,
  type Theme,
} from "./settings.ts"
