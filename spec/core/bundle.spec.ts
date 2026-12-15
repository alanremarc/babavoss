// A page as it is built: split where its code imports a part late, its stylesheet minified, a surface's fonts asked for
// at the shell's address first, and the shell's scripts and stylesheet gzipped beside them.
import { afterAll, describe, expect, it } from "bun:test"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildSurfaceUi, buildUi, GZIPPED } from "../../framework/core/surface/bundle.ts"

const dirs: string[] = []
const made = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "bundle-"))

  dirs.push(dir)
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)

  return dir
}
const built = () => {
  const out = mkdtempSync(join(tmpdir(), "bundle-out-"))

  dirs.push(out)

  return out
}
const named = (dir: string, pattern: RegExp) => readdirSync(dir).filter((file) => pattern.test(file))

afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("a surface's page", () => {
  const ui = made({
    "index.tsx": 'export default function Page() {\n  void import("./late.ts")\n\n  return null\n}\n',
    "late.ts": 'export const late = "a part of its own"\n',
  })

  it("is split where it imports a part late, the part a file of its own", async () => {
    const out = built()

    await buildSurfaceUi(ui, out, "/_s/notes")

    const parts = named(out, /\.js$/).map((file) => readFileSync(join(out, file), "utf8"))

    expect(parts.length).toBeGreaterThan(1)
    expect(parts.filter((part) => part.includes("a part of its own"))).toHaveLength(1)
  })

  it("under the shell, asks for each font at the shell's address first and at its own after", async () => {
    const out = built()

    await buildSurfaceUi(ui, out, "/_s/notes")

    const css = named(out, /\.css$/).map((file) => readFileSync(join(out, file), "utf8")).join("")
    const font = /src:url\(\/_\/([0-9a-f]+\.woff2)\)format\("woff2-variations"\),url\(\/_s\/notes\/_\/\1\)format\("woff2-variations"\)/

    expect(css).toMatch(font)
    expect(css).not.toContain("\n  ")
  })

  it("alone, at its own address, asks for its fonts there only", async () => {
    const out = built()

    await buildSurfaceUi(ui, out)

    const css = named(out, /\.css$/).map((file) => readFileSync(join(out, file), "utf8")).join("")

    expect(css).toContain("src:url(/_/")
    expect(css).not.toMatch(/woff2-variations"\),url\(/)
  })
})

it("the shell's page has a gzipped copy beside each script and stylesheet", async () => {
  const ui = made({
    "index.html": '<!doctype html><html><head></head><body><script type="module" src="./main.tsx"></script></body></html>',
    "main.tsx": 'import "./styles.css"\n\nexport const shell = "the shell"\n',
    "styles.css": '@import "babavoss/styles.css";\n',
  })
  const out = built()

  await buildUi(ui, out)

  const assets = named(out, /\.(?:js|css)$/)

  expect(assets.length).toBeGreaterThan(1)
  for (const file of assets) {
    expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(readFileSync(join(out, file + GZIPPED)))))).toBe(readFileSync(join(out, file), "utf8"))
  }
})
