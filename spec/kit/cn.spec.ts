// The kit's class-name merger knows the type scale: a size token is a font size, kept beside a text colour; and its
// tables, compiled ahead, are those cn compiles from its defaults told that scale.
import { describe, expect, it } from "bun:test"
import { readFileSync, writeFileSync } from "node:fs"
import { compileToSource } from "cn/compiler"
import { defaultConfig, mergeConfigs } from "cn/config"
import { cn } from "../../framework/kit/cn.ts"

const SCALE = { extend: { classGroups: { "font-size": [{ text: ["badge", "meta", "body", "large", "title", "figure"] }] } } }
const TABLES = new URL("../../framework/kit/cn-tables.ts", import.meta.url)

describe("the kit's cn", () => {
  it("keeps a type-scale size beside a text colour", () => {
    for (const size of ["text-badge", "text-meta", "text-body", "text-large", "text-title", "text-figure"]) expect(cn(`${size} text-muted-foreground`)).toBe(`${size} text-muted-foreground`)
  })

  it("lets a later size win over an earlier one, a token or Tailwind's", () => {
    expect(cn("text-xs text-meta")).toBe("text-meta")
    expect(cn("text-body", "text-meta")).toBe("text-meta")
  })

  it("merges by tables compiled from cn's defaults and the scale, written again with BABAVOSS_WRITE=1", () => {
    const kept = readFileSync(TABLES, "utf8")
    const banner = kept.split("\n").slice(0, 2).join("\n")
    const made = compileToSource(mergeConfigs(defaultConfig(), SCALE), { lang: "ts", banner })

    if (process.env.BABAVOSS_WRITE === "1") writeFileSync(TABLES, made)
    expect(process.env.BABAVOSS_WRITE === "1" ? made : kept).toBe(made)
  })
})
