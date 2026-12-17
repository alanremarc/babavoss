// End-to-end runtime verification across CLI, Host Daemon, headless Worker, browser handoff, permissions, and audit

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { AuditEvent, SaveEnvelope } from "../../src/contracts/index.ts"
import { connectSurface } from "../../src/client/index.ts"
import { SurfaceDaemon, WorkerHeadlessRuntime } from "../../src/daemon/index.ts"
import { createNotesSurface } from "../../skills/notes/surface.ts"

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
const SURF_CLI = join(REPO_ROOT, "src", "cli", "surf.ts")

const tempDirs: string[] = []
const daemons: SurfaceDaemon[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

async function pollUntil(predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (await predicate()) {
      return
    }
    await new Promise((r) => setTimeout(r, 15))
  }

  throw new Error(`pollUntil timed out after ${timeoutMs}ms`)
}

async function runSurf(
  args: readonly string[],
  env: { home: string; cwd: string },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, SURF_CLI, ...args], {
    cwd: env.cwd,
    env: {
      ...process.env,
      SURFACE_HOME: env.home,
      SURFACE_PORT: "0",
      SURFACE_HEADLESS: "worker",
    },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])

  return { exitCode, stdout, stderr }
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("Surface OS E2E runtime", () => {
  it("runs cold headless boot -> atomic save.json -> browser takeover + notice -> live collab -> 409 conflict -> hash-pinned permissions -> audit diagnose", async () => {
    const home = await makeTempDir("surface-e2e-home-")
    const project = await makeTempDir("surface-e2e-proj-")

    // Copy reference skills into throwaway project so we can safely test dist/ hash mutation
    await cp(join(REPO_ROOT, "skills", "notes"), join(project, "skills", "notes"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "board"), join(project, "skills", "board"), { recursive: true })

    // Start isolated Host Daemon with throwaway SURFACE_HOME and ephemeral port 0
    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    expect(info.port).toBeGreaterThan(0)

    const session = "e2e"

    // 1. Cold CLI call boots headless runtime -> act -> atomic write-through save.json
    const coldView = await runSurf(["notes", "/", "--session", session, "--project", project], { home, cwd: project })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain("notes / (gen 0)")
    expect(coldView.stdout).toContain("add")

    const act1 = await runSurf(
      ["notes", "add", "text=First note from CLI", "--gen", "0", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(act1.exitCode).toBe(0)
    expect(act1.stdout).toContain("200 OK notes (gen 1)")

    const savePath = join(home, "sessions", session, "notes.save.json")
    const saved1 = JSON.parse(await readFile(savePath, "utf8")) as SaveEnvelope
    expect(saved1.schemaVersion).toBe(1)
    expect(saved1.skill).toBe("notes")
    expect(saved1.session).toBe(session)
    expect(saved1.gen).toBe(1)
    expect((saved1.state as { notes: Array<{ text: string }> }).notes[0]?.text).toBe("First note from CLI")

    // Verify board visual skill boots headless cleanly without loading UI
    const boardBatch = await runSurf(
      [
        "--session",
        session,
        "--project",
        project,
        "--gen",
        "0",
        "-e",
        `board add_card title="Design microkernel" column=doing`,
        "-e",
        `board focus_column column=doing`,
        "-e",
        `board /`,
      ],
      { home, cwd: project },
    )
    expect(boardBatch.exitCode).toBe(0)
    expect(boardBatch.stdout).toContain("200 OK board (gen 1)")
    expect(boardBatch.stdout).toContain("200 OK board (gen 1, quiet)")

    // 2. Browser WS leader connection drains/stops headless, hydrates save.json, emits "opened by person" notice
    const htmlRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `notes.${session}.localhost:${info.port}` },
    })
    expect(htmlRes.status).toBe(200)
    const launchToken = htmlRes.headers.get("x-surface-launch-token")!
    expect(launchToken).toBeTruthy()

    let browserHostRef: ReturnType<typeof connectSurface>["host"] | undefined
    const browserSurface = createNotesSurface(() => browserHostRef)
    const browserTab = connectSurface({
      url: `ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(launchToken)}&skill=notes&session=${session}`,
      role: "browser",
      surface: browserSurface,
    })
    browserHostRef = browserTab.host

    await pollUntil(async () => {
      if (browserTab.role !== "leader") {
        return false
      }
      const v = await browserSurface.view("/")

      return v.facts.count === 1
    })

    // Confirm daemon lease owner switched to browser
    const lsAfterOpen = await runSurf(["ls", "--session", session, "--project", project], { home, cwd: project })
    expect(lsAfterOpen.exitCode).toBe(0)
    expect(lsAfterOpen.stdout).toContain("notice: opened by person: notes")
    expect(lsAfterOpen.stdout).toMatch(/notes\s+\[browser\]\s+gen=1/)

    // Human edits live in browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("add", { text: "Human edit in browser" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns 409 Conflict with net diff
    const staleAct = await runSurf(
      ["notes", "add", "text=Stale agent write", "--gen", "1", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain("409 Conflict notes: expected gen 1, current gen 2")
    expect(staleAct.stdout).toContain("Human edit in browser")

    // Agent adapts with current gen 2 -> executes live on browser leader (gen 2 -> 3)
    const liveAgentAct = await runSurf(
      ["notes", "add", "text=Agent collab note", "--gen", "2", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain("200 OK notes (gen 3)")

    // Confirm browser VM holds all 3 notes live
    const browserViewNow = await browserSurface.view("/")
    expect(browserViewNow.facts.count).toBe(3)

    // 4. Default-deny host.* rejects ungranted export, succeeds after bundleSha256-pinned grant, re-denies after dist/ tamper
    const deniedExport = await runSurf(
      ["notes", "export", "file=plan.md", "--gen", "3", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(deniedExport.exitCode).not.toBe(0)

    // Grant permissions pinned to current bundleSha256
    const permitRes = await runSurf(["permit", "notes", "--project", project], { home, cwd: project })
    expect(permitRes.exitCode).toBe(0)
    expect(permitRes.stdout).toContain("permitted notes (packed, bundleSha256=")

    // Now export succeeds and writes file into throwaway project/notes/plan.md
    const allowedExport = await runSurf(
      ["notes", "export", "file=plan.md", "--gen", "3", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(allowedExport.exitCode).toBe(0)
    expect(allowedExport.stdout).toContain("200 OK notes (gen 4)")
    const exportedContent = await readFile(join(project, "notes", "plan.md"), "utf8")
    expect(exportedContent).toContain("First note from CLI")
    expect(exportedContent).toContain("Human edit in browser")
    expect(exportedContent).toContain("Agent collab note")

    // Tamper with dist/surface.js -> bundleSha256 changes -> export is immediately re-denied
    const distJsPath = join(project, "skills", "notes", "dist", "surface.js")
    const originalDistJs = await readFile(distJsPath, "utf8")
    await writeFile(distJsPath, `${originalDistJs}\n// tampered\n`, "utf8")

    const tamperedExport = await runSurf(
      ["notes", "export", "file=tampered.md", "--gen", "4", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(tamperedExport.exitCode).not.toBe(0)

    // Close browser tab -> emits "closed by person" notice on next CLI read and reboots headless seamlessly from save.json
    browserTab.close?.()
    await pollUntil(() => daemon.getLeaseOwner(session, "notes") === "idle")

    const afterCloseView = await runSurf(
      ["notes", "/", "--full", "--session", session, "--project", project],
      { home, cwd: project },
    )
    expect(afterCloseView.exitCode).toBe(0)
    expect(afterCloseView.stdout).toContain("notice: closed by person: notes")
    expect(afterCloseView.stdout).toContain("notes / (gen 4)")
    expect(afterCloseView.stdout).toContain("Agent collab note")

    // 5. Audit JSONL captures view, act, syscall (allow + deny), and lease events; diagnose analyzes them
    const auditPath = join(home, "audit", `${session}.jsonl`)
    const rawAudit = await readFile(auditPath, "utf8")
    const events = rawAudit
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as AuditEvent)

    const kinds = new Set(events.map((e) => e.kind))
    expect(kinds.has("view")).toBe(true)
    expect(kinds.has("act")).toBe(true)
    expect(kinds.has("syscall")).toBe(true)
    expect(kinds.has("lease")).toBe(true)

    const diagRes = await runSurf(["diagnose", session, "--project", project], { home, cwd: project })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")
    expect(diagRes.stdout).toContain("capability_denied")
  })
})
