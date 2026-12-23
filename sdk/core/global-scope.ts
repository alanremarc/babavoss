// Where the voss leaves what a program and a screen need: `window`, or the VM's global object

import type { BabaBootstrapEnv } from "../contracts/index.ts"

export function getScope(): BabaBootstrapEnv {
  return (typeof window !== "undefined" ? window : globalThis) as unknown as BabaBootstrapEnv
}
