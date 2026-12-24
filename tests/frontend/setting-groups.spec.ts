// Unit tests for the settings as the page shows them: which groups the person set, and how a value reads

import { describe, expect, it } from "bun:test"
import { DEFAULT_STUDIO_SETTINGS, type SettingsSnapshot } from "../../sdk/contracts/index.ts"
import { formatGroupValue, inspectSettingGroup, shortenConfigPath } from "../../frontend/core/setting-groups.ts"

const SNAPSHOT: SettingsSnapshot = {
  effective: { ...DEFAULT_STUDIO_SETTINGS, mode: "dark", hue: 200, bar: false },
  set: { mode: "dark", hue: 200, bar: false },
  file: "/home/dev/.babavoss/config/settings.json",
}

describe("setting groups", () => {
  it("knows a group the person set, even by one of its keys, and what its default is", () => {
    expect(inspectSettingGroup(SNAPSHOT, "mode")).toMatchObject({ isSet: true, defaultSummary: "System" })
    expect(inspectSettingGroup(SNAPSHOT, "theme").isSet).toBe(true)
    expect(inspectSettingGroup(SNAPSHOT, "bar")).toMatchObject({ isSet: true, defaultSummary: "Shown" })
    expect(inspectSettingGroup(SNAPSHOT, "scale")).toMatchObject({ isSet: false, defaultSummary: "100%" })
    expect(inspectSettingGroup(null, "mode").isSet).toBe(false)
  })

  it("shortens the path of the settings file", () => {
    expect(shortenConfigPath(SNAPSHOT.file)).toBe("~/.babavoss/config/settings.json")
    expect(shortenConfigPath("/srv/voss/config/settings.json")).toBe("/srv/voss/config/settings.json")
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
