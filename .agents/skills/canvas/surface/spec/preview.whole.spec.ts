// The visual check takes a real screenshot and reports the canvas's measured layout.
import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { dirname } from "node:path"
import { documentOf, neutral } from "../document.ts"
import { chromePath, screenshot } from "../src/preview.ts"

test.skipIf(!chromePath())("renders the shared document at the requested width and reports horizontal overflow", async () => {
  const appearance = { ...neutral, mode: "dark" as const }
  const html = documentOf('<main style="width: 500px; height: 300px"><h1 style="margin:0">Canvas</h1></main>', appearance)
  const result = await screenshot(html, "preview-spec", { ...appearance, width: 390, height: 800 }, new AbortController().signal)

  try {
    const png = Buffer.from(await Bun.file(result.image).arrayBuffer())

    expect(png.toString("hex", 0, 8)).toBe("89504e470d0a1a0a")
    expect(png.readUInt32BE(16)).toBe(390)
    expect(png.readUInt32BE(20)).toBe(300)
    expect(result.diagnostics).toContain("Content is 500px wide in a 390px viewport")
    expect(await Bun.file(result.html).text()).toBe(html)
  } finally {
    await rm(dirname(result.image), { recursive: true, force: true })
  }
})
