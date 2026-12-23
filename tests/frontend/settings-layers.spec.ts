// Unit tests for 3-layer Settings inheritance resolution, shadowing detection, and grouped override counts

import { describe, expect, it } from "bun:test"
import { DEFAULT_STUDIO_SETTINGS, type LayeredSettingsSnapshot } from "../../sdk/contracts/index.ts"
import {
  countLayerGroups,
  extractGroupPatch,
  formatGroupValue,
  inspectSettingGroup,
  resolveSettingsAtLayer,
  shortenConfigPath,
} from "../../frontend/core/settings-layers.ts"

const SNAPSHOT: LayeredSettingsSnapshot = {
  effective: {
    ...DEFAULT_STUDIO_SETTINGS,
    mode: "light",
    theme: "ocean",
    hue: 200,
    tint: 20,
    vivid: 65,
    scale: 1.1,
  },
  origins: {
    mode: "local",
    theme: "home",
    hue: "home",
    tint: "home",
    vivid: "home",
    side: "default",
    motion: "default",
    scale: "person",
    bar: "default",
    calls: "default",
  },
  layers: {
    person: { mode: "dark", scale: 1.1 },
    home: { theme: "ocean", hue: 200, tint: 20, vivid: 65 },
    local: { mode: "light" },
  },
  files: {
    person: "/home/dev/.babavoss/config/settings.json",
    home: "/home/dev/app/.baba/settings.json",
    local: "/home/dev/app/.baba/settings.local.json",
  },
}

describe("settings-layers", () => {
  it("resolves layer-specific views without leaking higher overrides", () => {
    const atPerson = resolveSettingsAtLayer(SNAPSHOT, "person", DEFAULT_STUDIO_SETTINGS)
    expect(atPerson.mode).toBe("dark")
    expect(atPerson.theme).toBe("neutral")
    expect(atPerson.scale).toBe(1.1)

    const atHome = resolveSettingsAtLayer(SNAPSHOT, "home", DEFAULT_STUDIO_SETTINGS)
    expect(atHome.mode).toBe("dark")
    expect(atHome.theme).toBe("ocean")
    expect(atHome.scale).toBe(1.1)

    const atLocal = resolveSettingsAtLayer(SNAPSHOT, "local", DEFAULT_STUDIO_SETTINGS)
    expect(atLocal.mode).toBe("light")
    expect(atLocal.theme).toBe("ocean")
    expect(atLocal.scale).toBe(1.1)
  })

  it("detects shadowing, provenance, and parent fallback per layer", () => {
    // Viewing Mode on Person layer: set here ("dark"), shadowed by Local ("light"), parent is Default ("System")
    const modeAtPerson = inspectSettingGroup(SNAPSHOT, "mode", "person")
    expect(modeAtPerson.isSetInActive).toBe(true)
    expect(modeAtPerson.sourceAtActive).toBe("person")
    expect(modeAtPerson.parentSource).toBe("default")
    expect(modeAtPerson.parentSummary).toBe("System")
    expect(modeAtPerson.shadowedBy).toEqual({ layer: "local", summary: "Light" })
    expect(modeAtPerson.effectiveOrigin).toBe("local")
    expect(modeAtPerson.chain.map((c) => [c.origin, c.defined, c.isEffective, c.isSuperseded])).toEqual([
      ["default", true, false, true],
      ["person", true, false, true],
      ["home", false, false, false],
      ["local", true, true, false],
    ])

    // Viewing Mode on Local layer: set here ("light"), parent is Person ("Dark"), not shadowed
    const modeAtLocal = inspectSettingGroup(SNAPSHOT, "mode", "local")
    expect(modeAtLocal.isSetInActive).toBe(true)
    expect(modeAtLocal.parentSource).toBe("person")
    expect(modeAtLocal.parentSummary).toBe("Dark")
    expect(modeAtLocal.shadowedBy).toBeNull()

    // Viewing Scale on Local layer: inherited from Person ("110%"), not set in Local
    const scaleAtLocal = inspectSettingGroup(SNAPSHOT, "scale", "local")
    expect(scaleAtLocal.isSetInActive).toBe(false)
    expect(scaleAtLocal.sourceAtActive).toBe("person")
    expect(scaleAtLocal.shadowedBy).toBeNull()
  })

  it("counts overrides by logical group rather than raw JSON keys", () => {
    expect(countLayerGroups(SNAPSHOT, "person")).toBe(2) // mode + scale
    expect(countLayerGroups(SNAPSHOT, "home")).toBe(1) // theme (4 keys)
    expect(countLayerGroups(SNAPSHOT, "local")).toBe(1) // mode
  })

  it("extracts coupled patches for moving settings across layers", () => {
    expect(extractGroupPatch(SNAPSHOT, "home", "theme")).toEqual({
      theme: "ocean",
      hue: 200,
      tint: 20,
      vivid: 65,
    })
    expect(extractGroupPatch(SNAPSHOT, "local", "mode")).toEqual({ mode: "light" })
  })

  it("shortens config paths cleanly for display", () => {
    expect(shortenConfigPath("/home/dev/.babavoss/config/settings.json", "~/.babavoss/config/settings.json")).toBe("~/.babavoss/config/settings.json")
    expect(shortenConfigPath("/home/dev/app/.baba/settings.json", ".baba/settings.json")).toBe(".baba/settings.json")
    expect(shortenConfigPath("/home/dev/app/.baba/settings.local.json", ".baba/settings.local.json")).toBe(".baba/settings.local.json")
  })

  it("formats curated dynamic themes by name and arbitrary ones as Custom", () => {
    expect(
      formatGroupValue("theme", { ...DEFAULT_STUDIO_SETTINGS, theme: "dynamic", hue: 155, tint: 24, vivid: 52 }),
    ).toBe("Forest")
    expect(
      formatGroupValue("theme", { ...DEFAULT_STUDIO_SETTINGS, theme: "dynamic", hue: 240, tint: 40, vivid: 70 }),
    ).toBe("Custom (240°)")
  })
})
