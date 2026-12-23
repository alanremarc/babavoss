// The voss as Studio names it: its name, its address, and its version

import type { StudioBootstrap } from "../../sdk/contracts/index.ts"

export interface VossFacts {
  readonly name: string
  /** The voss as an address writes it. */
  readonly address: string
  readonly version: string
}

export function vossFacts(bootstrap: Pick<StudioBootstrap, "vossName" | "vossAddress" | "version">): VossFacts {
  return { name: bootstrap.vossName || "voss", address: bootstrap.vossAddress || "voss", version: bootstrap.version }
}
