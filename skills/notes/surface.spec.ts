// Black-box story() specification for the headless script-only notes skill

import { describe, expect, it } from "bun:test"
import { story } from "../../src/core/index.ts"
import { createNotesSurface } from "./surface.ts"

const DECLARED = {
  "host.fs.write": { paths: ["$WORKSPACE/notes/**"] },
}

describe("notes skill (black-box story)", () => {
  it("manages notes, enforces offered handles/422/409, exports via granted host.fs.write, and round-trips", async () => {
    const written: Array<{ path: string; content?: string }> = []
    const s = await story({
      skill: "notes",
      workspaceRoot: "/workspace",
      declaredCapabilities: DECLARED,
      grantedCapabilities: DECLARED,
      create: (host) => createNotesSurface(() => host),
      host: {
        fsWrite: (params) => {
          written.push({ path: params.path, content: params.content })

          return { path: params.path, bytesWritten: params.content?.length ?? 0 }
        },
      },
    })

    const initial = await s.agent.view("/")
    expect(initial.gen).toBe(0)
    expect(initial.snapshot.facts.count).toBe(0)
    expect(initial.snapshot.handles.map((h) => h.name)).toEqual(["add"])

    // Empty text refused with 422, gen unchanged
    const badAdd = await s.agent.act("add", { text: "   " }, { gen: 0 })
    expect(badAdd).toMatchObject({ ok: false, status: 422, gen: 0 })

    // Export refused when empty
    const emptyExport = await s.agent.act("export", { file: "out.md" }, { gen: 0 })
    expect(emptyExport).toMatchObject({ ok: false, status: 422, gen: 0 })

    // Add note advances gen and unlocks remove + export
    const added = await s.agent.act("add", { text: "Verify hash pin", tag: "security" }, { gen: 0 })
    expect(added).toMatchObject({ ok: true, status: 200, gen: 1 })

    const v1 = await s.agent.view("/")
    expect(v1.snapshot.handles.map((h) => h.name)).toEqual(["add", "remove", "export"])
    expect(v1.snapshot.links).toEqual(["/note/1"])

    // Stale gen returns 409
    const stale = await s.agent.act("add", { text: "Stale" }, { gen: 0 })
    expect(stale).toMatchObject({ ok: false, status: 409, expectedGen: 0, currentGen: 1 })

    // Granted export writes markdown
    const exported = await s.agent.act("export", { file: "out.md" }, { gen: 1 })
    expect(exported).toMatchObject({ ok: true, status: 200, gen: 2 })
    expect(written).toHaveLength(1)
    expect(written[0]?.path).toBe("notes/out.md")
    expect(written[0]?.content).toContain("Verify hash pin")

    // dump -> fresh VM -> load produces identical view
    const rt = await s.roundTrip("/")
    expect(rt.identical).toBe(true)
  })

  it("denies export cleanly when host.fs.write is not granted", async () => {
    const s = await story({
      skill: "notes",
      workspaceRoot: "/workspace",
      declaredCapabilities: DECLARED,
      create: (host) => createNotesSurface(() => host),
    })

    await s.agent.act("add", { text: "Needs permit" }, { gen: 0 })
    await expect(s.agent.act("export", { file: "blocked.md" }, { gen: 1 })).rejects.toThrow("no approved permission grant")
    expect(s.syscalls[0]?.decision).toBe("deny")
  })
})
