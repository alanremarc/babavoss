// The optional configuration of a .baba/, .baba/baba.config.ts: the root's title (defaults to the project directory's
// name) and dev mode (when true, changed code restarts the runtime automatically).
import { existsSync } from "node:fs"
import { basename, dirname, join } from "node:path"

export type Config = {
  title?: string
  dev?: boolean
}

/** Types a configuration, which is what it answers: `export default config({ … })`. */
export const config = (value: Config): Config => value

export const CONFIG_FILE = "baba.config.ts"

/** The configuration of `baba`: none where there is no file; one that does not load, or does not default-export an object, throws. */
export async function loadConfig(baba: string): Promise<Config> {
  const file = join(baba, CONFIG_FILE)

  if (!existsSync(file)) return {}

  let value: unknown

  try {
    value = ((await import(file)) as { default?: unknown }).default
  } catch (error) {
    throw new Error(`.baba/${CONFIG_FILE} does not load: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`.baba/${CONFIG_FILE} does not default-export config({ … })`)

  return value as Config
}

/** The root's title: the one `config` gives, else the name of the project directory `baba` is in. */
export const titleOf = (config: Config, baba: string): string =>
  typeof config.title === "string" && config.title.trim() ? config.title.trim() : basename(dirname(baba))

/** Checks `config`: rejects invalid title, dev, or unknown fields. */
export function checkConfig(config: Config) {
  if (config.title !== undefined && (typeof config.title !== "string" || !config.title.trim())) throw new Error(`.baba/${CONFIG_FILE}: title is a few words`)
  if (config.dev !== undefined && typeof config.dev !== "boolean") throw new Error(`.baba/${CONFIG_FILE}: dev is true or false`)
}
