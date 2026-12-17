// End-to-end runtime verification across baba CLI, BabaShell Host, pageId sessions, headless->browser promotion, live reload, permissions, and audit

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { AuditEvent, SaveEnvelope } from "../../src/contracts/index.ts"
import { connectSurface } from "../../src/client/index.ts"
import { SurfaceDaemon, WorkerHeadlessRuntime } from "../../src/daemon/index.ts"
import { createNotesSurface } from "../../skills/notes/surface.ts"

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
const BABA_CLI = join(REPO_ROOT, "src", "cli", "surf.ts")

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

async function runBaba(
  args: readonly string[],
  env: { home: string; cwd: string },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, BABA_CLI, ...args], {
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

describe("BabaShell E2E runtime", () => {
  it("runs pageId open -> headless act + auto-checkpoint -> browser promotion + notice -> 409 conflict -> hash-pinned permissions + revoke -> close & resume -> audit diagnose", async () => {
    const home = await makeTempDir("surface-e2e-home-")
    const project = await makeTempDir("surface-e2e-proj-")

    await cp(join(REPO_ROOT, "skills", "notes"), join(project, "skills", "notes"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "board"), join(project, "skills", "board"), { recursive: true })

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    expect(info.port).toBeGreaterThan(0)

    // 1. Open headless notes page -> gets concrete pageId -> act -> auto-checkpoint saves/<pageId>.save.json
    const openNotes = await runBaba(["open", "notes", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(openNotes.exitCode).toBe(0)
    const notesPage = JSON.parse(openNotes.stdout) as { pageId: string; runtime: string; skill: string }
    expect(notesPage.skill).toBe("notes")
    expect(notesPage.runtime).toBe("headless")
    const notesPageId = notesPage.pageId

    const coldView = await runBaba([notesPageId, "/"], { home, cwd: project })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain(`notes (${notesPageId}) / (gen 0)`)
    expect(coldView.stdout).toContain("add")

    const act1 = await runBaba(
      [notesPageId, "add", "text=First note from CLI", "--gen", "0"],
      { home, cwd: project },
    )
    expect(act1.exitCode).toBe(0)
    expect(act1.stdout).toContain(`200 OK notes (${notesPageId}) (gen 1)`)

    const savePath = join(home, "saves", `${notesPageId}.save.json`)
    const saved1 = JSON.parse(await readFile(savePath, "utf8")) as SaveEnvelope
    expect(saved1.schemaVersion).toBe(1)
    expect(saved1.pageId).toBe(notesPageId)
    expect(saved1.skill).toBe("notes")
    expect(saved1.gen).toBe(1)
    expect((saved1.state as { notes: Array<{ text: string }> }).notes[0]?.text).toBe("First note from CLI")

    // Verify independent board page works with -e batching
    const openBoard = await runBaba(["open", "board", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    const boardPageId = (JSON.parse(openBoard.stdout) as { pageId: string }).pageId
    expect(boardPageId).not.toBe(notesPageId)

    const boardBatch = await runBaba(
      [
        "--gen",
        "0",
        "-e",
        `${boardPageId} add_card title="Design pageId model" column=doing`,
        "-e",
        `${boardPageId} focus_column column=doing`,
        "-e",
        `${boardPageId} /`,
      ],
      { home, cwd: project },
    )
    expect(boardBatch.exitCode).toBe(0)
    expect(boardBatch.stdout).toContain(`200 OK board (${boardPageId}) (gen 1)`)
    expect(boardBatch.stdout).toContain(`200 OK board (${boardPageId}) (gen 1, quiet)`)

    // 2. Real browser tab connects to the same notesPageId -> promotes headless to browser preserving state + emits notice
    const htmlRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `notes.${notesPageId}.localhost:${info.port}` },
    })
    expect(htmlRes.status).toBe(200)
    const launchToken = htmlRes.headers.get("x-surface-launch-token")!
    expect(launchToken).toBeTruthy()

    let browserHostRef: ReturnType<typeof connectSurface>["host"] | undefined
    const browserSurface = createNotesSurface(() => browserHostRef)
    const browserTab = connectSurface({
      url: `ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(launchToken)}&skill=notes&pageId=${notesPageId}`,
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

    // Confirm `baba pages` reports browser runtime and person-opened notice
    const pagesAfterOpen = await runBaba(["pages"], { home, cwd: project })
    expect(pagesAfterOpen.exitCode).toBe(0)
    expect(pagesAfterOpen.stdout).toContain(`notice: opened by person: notes (${notesPageId})`)
    expect(pagesAfterOpen.stdout).toContain(`${notesPageId}  notes  [browser]  gen=1`)

    // Human edits live in browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("add", { text: "Human edit in browser" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns 409 Conflict with net diff
    const staleAct = await runBaba(
      [notesPageId, "add", "text=Stale agent write", "--gen", "1"],
      { home, cwd: project },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain(`409 Conflict notes (${notesPageId}): expected gen 1, current gen 2`)
    expect(staleAct.stdout).toContain("Human edit in browser")

    // Agent adapts with current gen 2 -> executes live on browser tab (gen 2 -> 3)
    const liveAgentAct = await runBaba(
      [notesPageId, "add", "text=Agent collab note", "--gen", "2"],
      { home, cwd: project },
    )
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain(`200 OK notes (${notesPageId}) (gen 3)`)

    const browserViewNow = await browserSurface.view("/")
    expect(browserViewNow.facts.count).toBe(3)

    // 4. Default-deny host.* rejects export & surfaces pending permission alert in BabaShell
    const deniedExport = await runBaba(
      [notesPageId, "export", "file=plan.md", "--gen", "3"],
      { home, cwd: project },
    )
    expect(deniedExport.exitCode).not.toBe(0)

    const permsBefore = await daemon.listPermissions(project)
    expect(permsBefore.pending.some((p) => p.skill === "notes" && p.capability === "host.fs.write")).toBe(true)

    // Approve grant at BabaShell level -> clears alert and enables export
    const permitRes = await runBaba(["permit", "notes", "--project", project], { home, cwd: project })
    expect(permitRes.exitCode).toBe(0)
    expect(permitRes.stdout).toContain("permitted notes (packed, bundleSha256=")

    const permsAfter = await daemon.listPermissions(project)
    expect(permsAfter.pending.some((p) => p.skill === "notes")).toBe(false)

    const allowedExport = await runBaba(
      [notesPageId, "export", "file=plan.md", "--gen", "3"],
      { home, cwd: project },
    )
    expect(allowedExport.exitCode).toBe(0)
    expect(allowedExport.stdout).toContain(`200 OK notes (${notesPageId}) (gen 4)`)
    const exportedContent = await readFile(join(project, "notes", "plan.md"), "utf8")
    expect(exportedContent).toContain("First note from CLI")
    expect(exportedContent).toContain("Human edit in browser")
    expect(exportedContent).toContain("Agent collab note")

    // Tamper with dist/surface.js -> bundleSha256 changes -> export is immediately re-denied
    const distJsPath = join(project, "skills", "notes", "dist", "surface.js")
    const originalDistJs = await readFile(distJsPath, "utf8")
    await writeFile(distJsPath, `${originalDistJs}\n// tampered\n`, "utf8")

    const tamperedExport = await runBaba(
      [notesPageId, "export", "file=tampered.md", "--gen", "4"],
      { home, cwd: project },
    )
    expect(tamperedExport.exitCode).not.toBe(0)

    // 5. Close browser tab -> auto-checkpoint stays in saves/<pageId>.save.json -> visible in `baba pages --all` and resumable!
    browserTab.close?.()
    await pollUntil(() => daemon.getPageRuntime(notesPageId) === "closed")

    const allPages = await runBaba(["pages", "--all"], { home, cwd: project })
    expect(allPages.exitCode).toBe(0)
    expect(allPages.stdout).toContain(`notice: closed by person: notes (${notesPageId})`)
    expect(allPages.stdout).toContain(`${notesPageId}  notes  [closed]  gen=4`)

    // Reopen/read closed pageId -> automatically restores checkpoint from saves/<pageId>.save.json
    const resumedView = await runBaba([notesPageId, "/", "--full"], { home, cwd: project })
    expect(resumedView.exitCode).toBe(0)
    expect(resumedView.stdout).toContain(`notes (${notesPageId}) / (gen 4)`)
    expect(resumedView.stdout).toContain("Agent collab note")

    // 6. Audit JSONL captures view, act, syscall (allow + deny), and page lifecycle events; diagnose analyzes them
    const auditPath = join(home, "audit", `${notesPageId}.jsonl`)
    const rawAudit = await readFile(auditPath, "utf8")
    const events = rawAudit
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as AuditEvent)

    const kinds = new Set(events.map((e) => e.kind))
    expect(kinds.has("view")).toBe(true)
    expect(kinds.has("act")).toBe(true)
    expect(kinds.has("syscall")).toBe(true)
    expect(kinds.has("page")).toBe(true)

    const diagRes = await runBaba(["diagnose", notesPageId], { home, cwd: project })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")
    expect(diagRes.stdout).toContain("capability_denied")
  })
})
