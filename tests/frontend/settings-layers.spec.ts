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
} from "../../frontend/settings-layers.ts"

const SNAPSHOT: LayeredSettingsSnapshot = {
  effective: {
    ...DEFAULT_STUDIO_SETTINGS,
    mode: "light",
    theme: "ocean",
    hue: 200,
    tint: 20,
    vivid: 65,
    scale: 1.1,
    workspaceIcon: "icon:rocket",
    workspaceColor: "blue",
  },
  origins: {
    mode: "local",
    theme: "project",
    hue: "project",
    tint: "project",
    vivid: "project",
    side: "default",
    motion: "default",
    scale: "user",
    guardrails: "default",
    workspaceIcon: "project",
    workspaceColor: "project",
    workspaceIconColor: "default",
  },
  layers: {
    user: { mode: "dark", scale: 1.1 },
    project: { theme: "ocean", hue: 200, tint: 20, vivid: 65, workspaceIcon: "icon:rocket", workspaceColor: "blue" },
    local: { mode: "light" },
  },
  files: {
    user: "/home/dev/.babavoss/config/settings.json",
    project: "/home/dev/app/.baba/settings.json",
    local: "/home/dev/app/.baba/settings.local.json",
  },
}

describe("settings-layers", () => {
  it("resolves layer-specific views without leaking higher overrides", () => {
    const atUser = resolveSettingsAtLayer(SNAPSHOT, "user", DEFAULT_STUDIO_SETTINGS)
    expect(atUser.mode).toBe("dark")
    expect(atUser.theme).toBe("neutral")
    expect(atUser.scale).toBe(1.1)

    const atProject = resolveSettingsAtLayer(SNAPSHOT, "project", DEFAULT_STUDIO_SETTINGS)
    expect(atProject.mode).toBe("dark")
    expect(atProject.theme).toBe("ocean")
    expect(atProject.scale).toBe(1.1)

    const atLocal = resolveSettingsAtLayer(SNAPSHOT, "local", DEFAULT_STUDIO_SETTINGS)
    expect(atLocal.mode).toBe("light")
    expect(atLocal.theme).toBe("ocean")
    expect(atLocal.scale).toBe(1.1)
  })

  it("detects shadowing, provenance, and parent fallback per layer", () => {
    // Viewing Mode on User layer: set here ("dark"), shadowed by Local ("light"), parent is Default ("System")
    const modeAtUser = inspectSettingGroup(SNAPSHOT, "mode", "user", true)
    expect(modeAtUser.isSetInActive).toBe(true)
    expect(modeAtUser.sourceAtActive).toBe("user")
    expect(modeAtUser.parentSource).toBe("default")
    expect(modeAtUser.parentSummary).toBe("System")
    expect(modeAtUser.shadowedBy).toEqual({ layer: "local", summary: "Light" })
    expect(modeAtUser.effectiveOrigin).toBe("local")
    expect(modeAtUser.chain.map((c) => [c.origin, c.defined, c.isEffective, c.isSuperseded])).toEqual([
      ["default", true, false, true],
      ["user", true, false, true],
      ["project", false, false, false],
      ["local", true, true, false],
    ])

    // Viewing Mode on Local layer: set here ("light"), parent is User ("Dark"), not shadowed
    const modeAtLocal = inspectSettingGroup(SNAPSHOT, "mode", "local", true)
    expect(modeAtLocal.isSetInActive).toBe(true)
    expect(modeAtLocal.parentSource).toBe("user")
    expect(modeAtLocal.parentSummary).toBe("Dark")
    expect(modeAtLocal.shadowedBy).toBeNull()

    // Viewing Scale on Local layer: inherited from User ("110%"), not set in Local
    const scaleAtLocal = inspectSettingGroup(SNAPSHOT, "scale", "local", true)
    expect(scaleAtLocal.isSetInActive).toBe(false)
    expect(scaleAtLocal.sourceAtActive).toBe("user")
    expect(scaleAtLocal.shadowedBy).toBeNull()
  })

  it("counts overrides by logical group rather than raw JSON keys", () => {
    expect(countLayerGroups(SNAPSHOT, "user")).toBe(2) // mode + scale
    expect(countLayerGroups(SNAPSHOT, "project")).toBe(2) // theme (4 keys) + workspaceIcon (2 keys)
    expect(countLayerGroups(SNAPSHOT, "local")).toBe(1) // mode
  })

  it("extracts coupled patches for moving settings across layers", () => {
    expect(extractGroupPatch(SNAPSHOT, "project", "theme")).toEqual({
      theme: "ocean",
      hue: 200,
      tint: 20,
      vivid: 65,
    })
    expect(extractGroupPatch(SNAPSHOT, "local", "mode")).toEqual({ mode: "light" })
  })

  it("omits user tier from workspaceIcon cascade chain", () => {
    const iconState = inspectSettingGroup(SNAPSHOT, "workspaceIcon", "local", true)
    expect(iconState.chain.map((c) => c.origin)).toEqual(["default", "project", "local"])
    expect(iconState.sourceAtActive).toBe("project")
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
