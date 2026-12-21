// Phase 1 Surface VM logic for the verification skill: suite discovery via host.fs.read, live step runs, and tree-staleness tracking

import type { ActResult, HandleDescriptor, HostCapabilityClient, SurfaceGlobal, ViewSnapshot } from "../../sdk/contracts/index.ts"
import { hostRefusal } from "../../sdk/core/calls.ts"
import { isCase, parseCase, parseSuite, type BrokenCase, type VerificationCase, type Where } from "./cases.ts"

export type StepOutcome = "pending" | "pass" | "fail" | "skip"

export interface RecordedStep {
  readonly step: number
  readonly act: string
  readonly expect: string
  result: StepOutcome
  note: string
  at?: string
}

export interface RunCaseRecord {
  readonly caseId: string
  readonly title: string
  readonly area: string
  readonly path: string
  readonly steps: RecordedStep[]
}

export interface VerificationRun {
  readonly id: number
  readonly label: string
  readonly head: string
  readonly startedAt: string
  account: string
  readonly cases: RunCaseRecord[]
}

interface VerificationState {
  nextRunId: number
  activeRunId: number | null
  gitHead?: string
  cases: VerificationCase[]
  broken: BrokenCase[]
  runs: VerificationRun[]
}

const RUBBER_STAMP_RE = /^(?:ok|okay|pass|passed|done|good|fine|works|worked|worked as expected|lgtm|yes|check|✓)\.?$/i

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function defaultState(): VerificationState {
  return {
    nextRunId: 1,
    activeRunId: null,
    cases: [],
    broken: [],
    runs: [],
  }
}

async function scanMarkdownDir(
  host: HostCapabilityClient,
  dirPath: string,
  where: Where,
  out: Array<{ path: string; where: Where; text: string }>,
): Promise<void> {
  let listing: { readonly entries?: readonly string[] }

  try {
    listing = await host.fs.read({ path: dirPath, listDir: true, label: "List use cases", kind: "read" })
  } catch {
    return
  }

  for (const name of listing.entries ?? []) {
    const child = `${dirPath}/${name}`

    if (name.endsWith(".md")) {
      try {
        const file = await host.fs.read({ path: child, label: "Read use case", kind: "read" })

        if (typeof file.content === "string") {
          out.push({ path: child, where, text: file.content })
        }
      } catch {
        // Skip unreadable file
      }
    } else if (!name.includes(".")) {
      await scanMarkdownDir(host, child, where, out)
    }
  }
}

function summarizeRun(run: VerificationRun, gitHead: string | undefined) {
  let pass = 0
  let fail = 0
  let skip = 0
  let pending = 0

  for (const c of run.cases) {
    for (const s of c.steps) {
      if (s.result === "pass") {
        pass += 1
      } else if (s.result === "fail") {
        fail += 1
      } else if (s.result === "skip") {
        skip += 1
      } else {
        pending += 1
      }
    }
  }

  const holds = gitHead === undefined || run.head === gitHead

  return {
    id: run.id,
    label: run.label,
    head: run.head,
    holds,
    startedAt: run.startedAt,
    account: run.account,
    counts: { pass, fail, skip, pending, total: pass + fail + skip + pending },
    cases: run.cases,
  }
}

export function createVerificationSurface(host?: HostCapabilityClient): SurfaceGlobal {
  let state: VerificationState = defaultState()

  function getHost(): HostCapabilityClient | undefined {
    if (host) {
      return host
    }
    if (typeof window !== "undefined") {
      return window.__surfaceHost
    }

    return undefined
  }

  function buildHandles(active: VerificationRun | undefined): readonly HandleDescriptor[] {
    const handles: HandleDescriptor[] = [
      {
        name: "sync_cases",
        description: "Load verification/**.md and .local/verification/**.md via host.fs.read and current git HEAD",
      },
      {
        name: "add_case",
        description: "Parse and add a verification markdown case directly to the suite",
        params: {
          path: { type: "string", required: false, description: "Logical path (default: .local/verification/<id>.md)" },
          markdown: { type: "string", required: true, description: "Full case markdown with frontmatter and ## Steps" },
        },
      },
    ]

    if (state.cases.length > 0) {
      handles.push({
        name: "run",
        description: "Start a new live verification run over selected case IDs or all",
        params: {
          cases: { type: "string", required: false, description: "Comma-separated case IDs or 'all' (default: all)" },
          label: { type: "string", required: true, description: "Short run label" },
          head: { type: "string", required: false, description: "Tree SHA stamped on the run" },
        },
      })
    }

    if (state.runs.length > 0) {
      handles.push({
        name: "select_run",
        description: "Quietly focus a verification run by id",
        params: { id: { type: "number", required: true } },
      })
    }

    if (active) {
      handles.push(
        {
          name: "step",
          description: "Record a live observed step outcome (pass|fail|skip) with verbatim stdout/status evidence",
          params: {
            runId: { type: "number", required: false },
            caseId: { type: "string", required: true },
            step: { type: "number", required: true, description: "1-based step index" },
            result: { type: "pass|fail|skip", required: true },
            note: { type: "string", required: true, description: "Observed command output, status, or exit code" },
          },
        },
        {
          name: "account",
          description: "Write the closing verification account (what was proved, what was not proved, and which tree)",
          params: {
            runId: { type: "number", required: false },
            text: { type: "string", required: true },
          },
        },
      )
    }

    return handles
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`
      const parts = normalized.split("/").filter(Boolean)
      let active = state.runs.find((r) => r.id === state.activeRunId)

      if (parts[0] === "runs" && parts[1] && /^\d+$/.test(parts[1])) {
        const byRoute = state.runs.find((r) => r.id === Number(parts[1]))

        if (byRoute) {
          active = byRoute
        }
      }

      return {
        route: normalized,
        title: active ? `Run #${active.id}: ${active.label}` : `Verification (${state.cases.length} cases)`,
        facts: {
          gitHead: state.gitHead ?? null,
          cases: state.cases.map((c) => ({
            id: c.id,
            title: c.title,
            area: c.area,
            where: c.where,
            path: c.path,
            covers: c.covers,
            steps: c.steps.length,
          })),
          broken: state.broken,
          activeRunId: active?.id ?? null,
          active: active ? summarizeRun(active, state.gitHead) : null,
          runs: state.runs.map((r) => {
            const summary = summarizeRun(r, state.gitHead)

            return {
              id: summary.id,
              label: summary.label,
              head: summary.head,
              holds: summary.holds,
              counts: summary.counts,
              hasAccount: summary.account.length > 0,
            }
          }),
        },
        handles: buildHandles(active),
        links: state.runs.map((r) => `/runs/${r.id}`),
      }
    },

    async act(handle: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (handle === "sync_cases") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host bridge unavailable in this environment" }
        }

        const collected: Array<{ path: string; where: Where; text: string }> = []
        let fsError: string | null = null

        try {
          await bridge.fs.read({ path: "verification", listDir: true, label: "List use cases", kind: "read" }).catch((err: unknown) => {
            const refusal = hostRefusal(err)

            if (refusal !== null) {
              fsError = refusal
            }
          })
          if (fsError) {
            return { ok: false, status: 422, reason: fsError }
          }
          await scanMarkdownDir(bridge, "verification", "shared", collected)
          await scanMarkdownDir(bridge, ".local/verification", "local", collected)
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) }
        }

        try {
          const headRes = await bridge.exec({ command: "git", args: ["rev-parse", "--short", "HEAD"], label: "Read git state", kind: "read" })
          const statusRes = await bridge.exec({ command: "git", args: ["status", "--porcelain"], label: "Read git state", kind: "read" })
          const shortHead = headRes.stdout.trim()
          const dirty = statusRes.stdout.trim().length > 0
          state.gitHead = shortHead ? (dirty ? `${shortHead}-dirty` : shortHead) : undefined
        } catch {
          // git optional
        }

        const parsed = parseSuite(collected)
        state.cases = parsed.cases
        state.broken = parsed.broken

        return {
          ok: true,
          route: "/",
          summary: `loaded ${parsed.cases.length} cases (${parsed.broken.length} broken)${state.gitHead ? ` at ${state.gitHead}` : ""}`,
        }
      }

      if (handle === "add_case") {
        const markdown = typeof data.markdown === "string" ? data.markdown : ""

        if (!markdown.trim()) {
          return { ok: false, status: 422, reason: "markdown is required" }
        }
        const path =
          typeof data.path === "string" && data.path.trim()
            ? data.path.trim()
            : `.local/verification/case-${state.cases.length + 1}.md`
        const where: Where = path.startsWith("verification/") ? "shared" : "local"
        const parsed = parseCase(path, where, markdown)

        if (!isCase(parsed)) {
          return { ok: false, status: 422, reason: `invalid case: ${parsed.why}` }
        }
        const idx = state.cases.findIndex((c) => c.id === parsed.id)
        if (idx >= 0) {
          state.cases[idx] = parsed
        } else {
          state.cases.push(parsed)
        }

        return { ok: true, route: "/", summary: `added case ${parsed.id} (${parsed.steps.length} steps)` }
      }

      if (handle === "run") {
        if (state.cases.length === 0) {
          return { ok: false, status: 422, reason: "no verification cases loaded — call sync_cases or add_case first" }
        }
        const label = typeof data.label === "string" ? data.label.trim() : ""

        if (!label) {
          return { ok: false, status: 422, reason: "label is required to start a run" }
        }
        const casesArg = typeof data.cases === "string" && data.cases.trim() ? data.cases.trim() : "all"
        const selected =
          casesArg === "all"
            ? state.cases
            : casesArg
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
                .map((id) => state.cases.find((c) => c.id === id))
                .filter((c): c is VerificationCase => Boolean(c))

        if (selected.length === 0) {
          return { ok: false, status: 422, reason: `no matching cases found for "${casesArg}"` }
        }
        const head =
          typeof data.head === "string" && data.head.trim()
            ? data.head.trim()
            : state.gitHead ?? `tree-${state.nextRunId}`

        const run: VerificationRun = {
          id: state.nextRunId,
          label,
          head,
          startedAt: new Date().toISOString(),
          account: "",
          cases: selected.map((c) => ({
            caseId: c.id,
            title: c.title,
            area: c.area,
            path: c.path,
            steps: c.steps.map((s, idx) => ({
              step: idx + 1,
              act: s.act,
              expect: s.expect,
              result: "pending",
              note: "",
            })),
          })),
        }
        state.nextRunId += 1
        state.runs.unshift(run)
        state.activeRunId = run.id

        return { ok: true, route: `/runs/${run.id}`, summary: `started run #${run.id} (${run.cases.length} cases)` }
      }

      if (handle === "select_run") {
        const id = typeof data.id === "number" ? data.id : Number(data.id)
        const target = state.runs.find((r) => r.id === id)

        if (!target) {
          return { ok: false, status: 422, reason: `run #${String(data.id)} not found` }
        }
        state.activeRunId = target.id

        return { ok: true, quiet: true, route: `/runs/${target.id}`, summary: `selected run #${target.id}` }
      }

      const runId = data.runId !== undefined ? Number(data.runId) : state.activeRunId
      const run = state.runs.find((r) => r.id === runId)

      if (!run) {
        return { ok: false, status: 422, reason: "no active run — call run first" }
      }

      if (handle === "step") {
        const caseId = typeof data.caseId === "string" ? data.caseId.trim() : ""
        const stepNum = typeof data.step === "number" ? data.step : Number(data.step)
        const result = typeof data.result === "string" ? data.result.trim().toLowerCase() : ""
        const note = typeof data.note === "string" ? data.note.trim() : ""

        if (result !== "pass" && result !== "fail" && result !== "skip") {
          return { ok: false, status: 422, reason: `invalid result "${result}" (expected pass|fail|skip)` }
        }
        if (!note || RUBBER_STAMP_RE.test(note)) {
          return {
            ok: false,
            status: 422,
            reason: "note must record concrete observed output (command, stdout, HTTP status, or exit code) — never 'ok'",
          }
        }
        const caseRec = run.cases.find((c) => c.caseId === caseId)

        if (!caseRec) {
          return { ok: false, status: 422, reason: `case "${caseId}" is not in run #${run.id}` }
        }
        const stepRec = caseRec.steps.find((s) => s.step === stepNum)

        if (!stepRec) {
          return { ok: false, status: 422, reason: `step #${String(data.step)} not found in case "${caseId}"` }
        }
        stepRec.result = result as StepOutcome
        stepRec.note = note
        stepRec.at = new Date().toISOString()

        return { ok: true, route: `/runs/${run.id}`, summary: `recorded ${result} for ${caseId}#${stepNum}` }
      }

      if (handle === "account") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return { ok: false, status: 422, reason: "account text cannot be empty" }
        }
        run.account = text

        return { ok: true, route: `/runs/${run.id}`, summary: `recorded closing account for run #${run.id}` }
      }

      return { ok: false, status: 422, reason: `unknown handle "${handle}"` }
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    load(snapshot: unknown): void {
      if (!isRecord(snapshot)) {
        state = defaultState()

        return
      }
      state = {
        nextRunId: typeof snapshot.nextRunId === "number" ? snapshot.nextRunId : 1,
        activeRunId: typeof snapshot.activeRunId === "number" ? snapshot.activeRunId : null,
        ...(typeof snapshot.gitHead === "string" ? { gitHead: snapshot.gitHead } : {}),
        cases: Array.isArray(snapshot.cases) ? (JSON.parse(JSON.stringify(snapshot.cases)) as VerificationCase[]) : [],
        broken: Array.isArray(snapshot.broken) ? (JSON.parse(JSON.stringify(snapshot.broken)) as BrokenCase[]) : [],
        runs: Array.isArray(snapshot.runs) ? (JSON.parse(JSON.stringify(snapshot.runs)) as VerificationRun[]) : [],
      }
    },
  }
}

if (typeof window !== "undefined") {
  window.__surface = createVerificationSurface()
}
