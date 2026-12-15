// Package version and repository metadata: VERSION is read on load, running() reads the live package.json.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "bun:test"
import { REPOSITORY, running, VERSION } from "../../framework/runtime/update.ts"

test("exposes the package version and repository slug", () => {
  expect(VERSION).toMatch(/^\d+\.\d+\.\d+/)
  expect(running()).toBe(VERSION)
  expect(REPOSITORY).toBe("alanremarc/babavoss")
})

test("running() reads the live package.json while VERSION keeps what was loaded", async () => {
  const pack = mkdtempSync(join(tmpdir(), "update-"))
  const runtime = new URL("../../framework/runtime/", import.meta.url).pathname

  try {
    mkdirSync(join(pack, "framework/runtime"), { recursive: true })
    cpSync(join(runtime, "update.ts"), join(pack, "framework/runtime/update.ts"))
    writeFileSync(join(pack, "package.json"), JSON.stringify({ version: "1.0.0" }))

    const loaded = (await import(join(pack, "framework/runtime/update.ts"))) as typeof import("../../framework/runtime/update.ts")

    expect(loaded.VERSION).toBe("1.0.0")
    expect(loaded.running()).toBe("1.0.0")
    writeFileSync(join(pack, "package.json"), JSON.stringify({ version: "1.1.0" }))
    expect(loaded.VERSION).toBe("1.0.0")
    expect(loaded.running()).toBe("1.1.0")
  } finally {
    rmSync(pack, { recursive: true, force: true })
  }
})
