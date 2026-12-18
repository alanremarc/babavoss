// Black-box story() spec for the explorer skill: journal, traces, self-verifying pieces (hold/moved/changed/gone), strokes, and round-trip

import { describe, expect, it } from "bun:test"
import { story } from "../../sdk/core/index.ts"
import { createExplorerSurface } from "./surface.ts"

describe("explorer skill (black-box story)", () => {
  it("tracks explorations, traces, self-verifying kept pieces, strokes, and round-trips", async () => {
    let fileContent: string | null = "line 1\nexport const PORT = 7777\nline 3\n"
    const s = await story({
      skill: "explorer",
      declaredCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/**"] },
        "host.exec": { commands: ["git"] },
      },
      grantedCapabilities: {
        "host.fs.read": { paths: ["$WORKSPACE/**"] },
        "host.exec": { commands: ["git"] },
      },
      create: (host) => createExplorerSurface(host),
      host: {
        fsRead: async ({ path, listDir }) => {
          if (listDir) {
            return { path, entries: ["src", "package.json"] }
          }
          if (path === "src/port.ts") {
            if (fileContent === null) {
              throw new Error("ENOENT")
            }

            return { path, content: fileContent }
          }
          throw new Error(`not found: ${path}`)
        },
        exec: async ({ args }) => {
          if (args?.includes("--name-status")) {
            return { exitCode: 0, stdout: "M\tsrc/port.ts\n", stderr: "" }
          }

          return { exitCode: 0, stdout: "abc1234 feat: update port\n", stderr: "" }
        },
      },
    })

    const { agent } = s

    // Start exploration, read file, keep stamped range, answer
    expect((await agent.act("explore", { question: "Where is the default port chosen?" }, { gen: 0 })).ok).toBe(true)
    expect((await agent.act("read_file", { path: "src/port.ts" }, { gen: 1 })).ok).toBe(true)
    expect(
      (
        await agent.act(
          "keep",
          { path: "src/port.ts", start: 2, end: 2, why: "Default port 7777 is defined here" },
          { gen: 2 },
        )
      ).ok,
    ).toBe(true)
    expect((await agent.act("answer", { text: "Chosen as 7777 in src/port.ts:2." }, { gen: 3 })).ok).toBe(true)

    // Verify hold
    expect((await agent.act("verify_pieces", undefined, { gen: 4 })).ok).toBe(true)
    const v1 = await agent.view("/journal", { full: true })
    expect((v1.snapshot.facts.active as { pieces: Array<{ status: string }> }).pieces[0]?.status).toBe("hold")

    // Shift lines -> moved
    fileContent = "// header\n// extra\nline 1\nexport const PORT = 7777\nline 3\n"
    expect((await agent.act("verify_pieces", undefined, { gen: 5 })).ok).toBe(true)
    const v2 = await agent.view("/journal", { full: true })
    const movedPiece = (v2.snapshot.facts.active as { pieces: Array<{ status: string; movedTo?: { start: number } }> }).pieces[0]
    expect(movedPiece?.status).toBe("moved")
    expect(movedPiece?.movedTo?.start).toBe(4)

    // Mutate content -> changed
    fileContent = "export const PORT = 8080\n"
    expect((await agent.act("verify_pieces", undefined, { gen: 6 })).ok).toBe(true)
    const v3 = await agent.view("/journal", { full: true })
    expect((v3.snapshot.facts.active as { pieces: Array<{ status: string }> }).pieces[0]?.status).toBe("changed")

    // Remove file -> gone
    fileContent = null
    expect((await agent.act("verify_pieces", undefined, { gen: 7 })).ok).toBe(true)
    const v4 = await agent.view("/journal", { full: true })
    expect((v4.snapshot.facts.active as { pieces: Array<{ status: string }> }).pieces[0]?.status).toBe("gone")

    // Add stroke & round-trip
    expect((await agent.act("add_stroke", { area: "src/daemon/", intent: "Keep port resolution pure" }, { gen: 8 })).ok).toBe(true)
    const trip = await s.roundTrip("/journal")
    expect(trip.identical).toBe(true)
  })
})
