// Unit tests for Files's read-only disk layer: directory sorting, bounded text/image/binary readers, route encoding,
// and BFS filename search ranking.
import { describe, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { decodeRoutePath, encodeRoutePath, listDir, MAX_TEXT_BYTES, readFileEntry, searchFiles } from "../src/disk.ts"

describe("files disk helpers", () => {
  test("reads UTF-8 text, caps oversized text, detects binary hex dumps, and encodes inline PNG images", () => {
    const dir = mkdtempSync(join(tmpdir(), "files-disk-"))

    try {
      const tsPath = join(dir, "sample.ts")
      const binPath = join(dir, "blob.bin")
      const pngPath = join(dir, "dot.png")
      const bigPath = join(dir, "huge.txt")

      writeFileSync(tsPath, "const x = 1\nconst y = 2\n")
      writeFileSync(binPath, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01, 0x02, 0x03]))
      writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      writeFileSync(bigPath, "a".repeat(MAX_TEXT_BYTES + 128))

      const textView = readFileEntry(tsPath)

      expect(textView.kind).toBe("text")
      if (textView.kind === "text") {
        expect(textView.language).toBe("typescript")
        expect(textView.lines).toBe(3)
        expect(textView.truncated).toBe(false)
      }

      const binView = readFileEntry(binPath)

      expect(binView.kind).toBe("binary")
      if (binView.kind === "binary") {
        expect(binView.hexPreview).toContain("7f 45 4c 46")
      }

      const imgView = readFileEntry(pngPath)

      expect(imgView.kind).toBe("image")
      if (imgView.kind === "image") {
        expect(imgView.dataUrl.startsWith("data:image/png;base64,")).toBe(true)
      }

      const bigView = readFileEntry(bigPath)

      expect(bigView.kind).toBe("text")
      if (bigView.kind === "text") {
        expect(bigView.truncated).toBe(true)
        expect(bigView.content.length).toBe(MAX_TEXT_BYTES)
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("sorts folders before files, respects hidden toggle, and round-trips encoded route paths", () => {
    const dir = mkdtempSync(join(tmpdir(), "files-list-"))

    try {
      mkdirSync(join(dir, "zeta"))
      mkdirSync(join(dir, "alpha"))
      writeFileSync(join(dir, "b.ts"), "")
      writeFileSync(join(dir, "a.ts"), "")
      writeFileSync(join(dir, ".secret"), "")

      const visible = listDir(dir, false)

      expect(visible.entries.map((e) => e.name)).toEqual(["alpha", "zeta", "a.ts", "b.ts"])

      const withDot = listDir(dir, true)

      expect(withDot.entries.some((e) => e.name === ".secret")).toBe(true)

      const encoded = encodeRoutePath(join(dir, "a.ts"))

      expect(decodeRoutePath(encoded, dir)).toBe(join(dir, "a.ts"))

      const hits = searchFiles(dir, "alpha", false)

      expect(hits.hits.map((h) => h.relPath)).toEqual(["alpha"])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
