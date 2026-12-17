// Phase 1 Surface VM logic for the review skill: perspectives, findings, builder answers, head-bound signatures, and fixed score arithmetic

import type { ActResult, HandleDescriptor, HostCapabilityClient, SurfaceGlobal, ViewSnapshot } from "../../src/contracts/index.ts"
import {
  computeStanding,
  RULE,
  scorePerspective,
  WEIGHTS,
  type Finding,
  type FindingState,
  type Perspective,
  type ReviewRecord,
  type Severity,
} from "./score.ts"

interface ReviewState {
  nextReviewId: number
  activeReviewId: number | null
  gitHead?: string
  gitBranch?: string
  gitChangedFiles: string[]
  reviews: ReviewRecord[]
}

const VALID_SEVERITIES = new Set<string>(["blocker", "should", "note"])
const DEFAULT_PERSPECTIVES: readonly { readonly name: string; readonly framing: string }[] = [
  { name: "security", framing: "Attacker reading boundaries, trust edges, and privilege escalation" },
  { name: "cleanliness", framing: "Maintainer reading structure, naming, invariants, and drift" },
  { name: "testing", framing: "Failure-first reader checking what specs actually prove and miss" },
  { name: "lean", framing: "Grounded cutter checking whether every file and concept earns its keep" },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function defaultState(): ReviewState {
  return {
    nextReviewId: 1,
    activeReviewId: null,
    gitChangedFiles: [],
    reviews: [],
  }
}

function parsePerspectivesArg(raw: unknown): Perspective[] {
  if (typeof raw === "string" && raw.trim().length > 0) {
    const names = raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)

    if (names.length > 0) {
      return [...new Set(names)].map((name) => {
        const preset = DEFAULT_PERSPECTIVES.find((p) => p.name === name)

        return {
          name,
          framing: preset?.framing ?? `Independent ${name} reviewer`,
        }
      })
    }
  }

  return DEFAULT_PERSPECTIVES.map((p) => ({ name: p.name, framing: p.framing }))
}

export function createReviewSurface(host?: HostCapabilityClient): SurfaceGlobal {
  let state: ReviewState = defaultState()

  function getHost(): HostCapabilityClient | undefined {
    if (host) {
      return host
    }
    if (typeof window !== "undefined") {
      return window.__surfaceHost
    }

    return undefined
  }

  function findReview(idRaw: unknown): ReviewRecord | undefined {
    const id = typeof idRaw === "number" ? idRaw : Number(idRaw)

    if (!Number.isInteger(id)) {
      return state.reviews.find((r) => r.id === state.activeReviewId)
    }

    return state.reviews.find((r) => r.id === id)
  }

  function reviewSummary(review: ReviewRecord) {
    const st = computeStanding(review, state.gitHead)
    const openCount = review.findings.filter((f) => f.state !== "closed").length

    return {
      id: review.id,
      title: review.title,
      base: review.base,
      head: review.head,
      account: review.account,
      createdAt: review.createdAt,
      standing: st,
      openFindings: openCount,
      totalFindings: review.findings.length,
      perspectives: review.perspectives.map((p) => scorePerspective(review, p, state.gitHead)),
      findings: review.findings,
    }
  }

  function buildHandles(active: ReviewRecord | undefined): readonly HandleDescriptor[] {
    const handles: HandleDescriptor[] = [
      {
        name: "open_review",
        description: "Start a new multi-perspective review for the current change",
        params: {
          title: { type: "string", required: true, description: "Short summary of the change" },
          base: { type: "string", required: false, description: "Base ref (default: main)" },
          head: { type: "string", required: false, description: "Head tree/commit SHA" },
          perspectives: { type: "string", required: false, description: "Comma-separated names (default: security,cleanliness,testing,lean)" },
        },
      },
      {
        name: "sync_git",
        description: "Read current git HEAD, branch, and changed files via host.exec (marks moved signatures stale)",
        params: {
          base: { type: "string", required: false, description: "Base ref for diff file list" },
        },
      },
    ]

    if (state.reviews.length > 0) {
      handles.push({
        name: "select_review",
        description: "Quietly focus a review by id",
        params: {
          id: { type: "number", required: true },
        },
      })
    }

    if (active) {
      handles.push(
        {
          name: "account",
          description: "Record the builder's account of what changed and what was verified",
          params: {
            id: { type: "number", required: false },
            text: { type: "string", required: true },
          },
        },
        {
          name: "add_perspective",
          description: "Add another independent review perspective",
          params: {
            id: { type: "number", required: false },
            name: { type: "string", required: true },
            framing: { type: "string", required: false },
          },
        },
        {
          name: "finding",
          description: "Record an evidence-backed finding under a perspective",
          params: {
            id: { type: "number", required: false },
            perspective: { type: "string", required: true },
            severity: { type: "blocker|should|note", required: true },
            where: { type: "string", required: true, description: "File path and line/symbol" },
            summary: { type: "string", required: true },
            by: { type: "string", required: false },
          },
        },
        {
          name: "sign",
          description: "Sign a perspective on the current head tree (computed score becomes live once all sign)",
          params: {
            id: { type: "number", required: false },
            perspective: { type: "string", required: true },
            note: { type: "string", required: true },
            by: { type: "string", required: false },
            head: { type: "string", required: false },
          },
        },
      )

      if (active.findings.length > 0) {
        handles.push(
          {
            name: "answer",
            description: "Builder answers a finding (marks fixed or disputed — still counts until reviewer closes it)",
            params: {
              id: { type: "number", required: false },
              finding: { type: "number", required: true },
              state: { type: "fixed|disputed", required: true },
              text: { type: "string", required: true },
              by: { type: "string", required: false },
            },
          },
          {
            name: "resolve",
            description: "Reviewer closes or reopens a finding after verifying the fix",
            params: {
              id: { type: "number", required: false },
              finding: { type: "number", required: true },
              state: { type: "closed|open", required: true },
              note: { type: "string", required: false },
              by: { type: "string", required: false },
            },
          },
        )
      }
    }

    return handles
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`
      const parts = normalized.split("/").filter(Boolean)
      let focused = state.reviews.find((r) => r.id === state.activeReviewId)
      let focusedPerspective: string | undefined

      if (parts[0] && /^\d+$/.test(parts[0])) {
        const byRoute = state.reviews.find((r) => r.id === Number(parts[0]))

        if (byRoute) {
          focused = byRoute
        }
        if (parts[1] === "perspectives" && parts[2]) {
          focusedPerspective = decodeURIComponent(parts[2])
        }
      }

      const activeSummary = focused ? reviewSummary(focused) : null

      return {
        route: normalized,
        title: focused
          ? `Review #${focused.id}: ${focused.title}${focusedPerspective ? ` (${focusedPerspective})` : ""}`
          : `Reviews (${state.reviews.length})`,
        facts: {
          rule: RULE,
          weights: WEIGHTS,
          gitHead: state.gitHead ?? null,
          gitBranch: state.gitBranch ?? null,
          gitChangedFiles: state.gitChangedFiles,
          activeReviewId: focused?.id ?? null,
          focusedPerspective: focusedPerspective ?? null,
          active: activeSummary,
          reviews: state.reviews.map((r) => ({
            id: r.id,
            title: r.title,
            base: r.base,
            head: r.head,
            standing: computeStanding(r, state.gitHead),
            openFindings: r.findings.filter((f) => f.state !== "closed").length,
            totalFindings: r.findings.length,
          })),
        },
        handles: buildHandles(focused),
        links: state.reviews.map((r) => `/${r.id}`),
      }
    },

    async act(handle: string, payload?: unknown): Promise<ActResult> {
      const data = isRecord(payload) ? payload : {}

      if (handle === "open_review") {
        const title = typeof data.title === "string" ? data.title.trim() : ""

        if (!title) {
          return { ok: false, status: 422, reason: "title is required to open a review" }
        }
        const base = typeof data.base === "string" && data.base.trim() ? data.base.trim() : "main"
        const head =
          typeof data.head === "string" && data.head.trim()
            ? data.head.trim()
            : state.gitHead ?? `tree-${state.nextReviewId}`
        const review: ReviewRecord = {
          id: state.nextReviewId,
          title,
          base,
          head,
          account: "",
          createdAt: new Date().toISOString(),
          perspectives: parsePerspectivesArg(data.perspectives),
          findings: [],
          nextFindingId: 1,
        }
        state.nextReviewId += 1
        state.reviews.unshift(review)
        state.activeReviewId = review.id

        return { ok: true, route: `/${review.id}`, summary: `opened review #${review.id} (${review.perspectives.length} perspectives)` }
      }

      if (handle === "select_review") {
        const target = findReview(data.id)

        if (!target) {
          return { ok: false, status: 422, reason: `review #${String(data.id)} not found` }
        }
        state.activeReviewId = target.id

        return { ok: true, quiet: true, route: `/${target.id}`, summary: `selected review #${target.id}` }
      }

      if (handle === "sync_git") {
        const bridge = getHost()

        if (!bridge) {
          return { ok: false, status: 422, reason: "host.exec bridge is unavailable in this environment" }
        }
        try {
          const headRes = await bridge.exec({ command: "git", args: ["rev-parse", "--short", "HEAD"] })
          const branchRes = await bridge.exec({ command: "git", args: ["rev-parse", "--abbrev-ref", "HEAD"] })
          const statusRes = await bridge.exec({ command: "git", args: ["status", "--porcelain"] })
          const shortHead = headRes.stdout.trim()
          const dirty = statusRes.stdout.trim().length > 0
          state.gitHead = shortHead ? (dirty ? `${shortHead}-dirty` : shortHead) : undefined
          state.gitBranch = branchRes.stdout.trim() || undefined

          const base = typeof data.base === "string" && data.base.trim() ? data.base.trim() : "HEAD"
          const diffArgs = base === "HEAD" ? ["status", "--porcelain"] : ["diff", "--name-only", base]
          const diffRes = await bridge.exec({ command: "git", args: diffArgs })
          state.gitChangedFiles = diffRes.stdout
            .split(/\r?\n/)
            .map((line) => (base === "HEAD" ? line.slice(3).trim() : line.trim()))
            .filter(Boolean)

          return {
            ok: true,
            route: state.activeReviewId ? `/${state.activeReviewId}` : "/",
            summary: `synced git head ${state.gitHead ?? "unknown"} (${state.gitChangedFiles.length} changed files)`,
          }
        } catch (err) {
          return {
            ok: false,
            status: 422,
            reason: err instanceof Error ? err.message : String(err),
          }
        }
      }

      const review = findReview(data.id)

      if (!review) {
        return { ok: false, status: 422, reason: "no active review — call open_review first" }
      }

      if (handle === "account") {
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return { ok: false, status: 422, reason: "account text cannot be empty" }
        }
        review.account = text

        return { ok: true, route: `/${review.id}`, summary: `updated builder account on review #${review.id}` }
      }

      if (handle === "add_perspective") {
        const name = typeof data.name === "string" ? data.name.trim().toLowerCase() : ""

        if (!name || !/^[a-z0-9-]+$/.test(name)) {
          return { ok: false, status: 422, reason: "perspective name must be lowercase kebab-case" }
        }
        if (review.perspectives.some((p) => p.name === name)) {
          return { ok: false, status: 422, reason: `perspective "${name}" already exists` }
        }
        const framing = typeof data.framing === "string" && data.framing.trim() ? data.framing.trim() : `Independent ${name} reviewer`
        review.perspectives.push({ name, framing })

        return { ok: true, route: `/${review.id}`, summary: `added perspective ${name}` }
      }

      if (handle === "finding") {
        const perspectiveName = typeof data.perspective === "string" ? data.perspective.trim().toLowerCase() : ""
        const perspective = review.perspectives.find((p) => p.name === perspectiveName)

        if (!perspective) {
          return { ok: false, status: 422, reason: `perspective "${perspectiveName}" not found in review #${review.id}` }
        }
        const severity = typeof data.severity === "string" ? data.severity.trim().toLowerCase() : ""

        if (!VALID_SEVERITIES.has(severity)) {
          return { ok: false, status: 422, reason: `invalid severity "${severity}" (expected blocker|should|note)` }
        }
        const where = typeof data.where === "string" ? data.where.trim() : ""
        const summary = typeof data.summary === "string" ? data.summary.trim() : ""

        if (!where || !summary) {
          return { ok: false, status: 422, reason: "both where and summary are required for a finding" }
        }
        const by = typeof data.by === "string" && data.by.trim() ? data.by.trim() : perspectiveName
        const item: Finding = {
          id: review.nextFindingId,
          perspective: perspectiveName,
          severity: severity as Severity,
          where,
          summary,
          by,
          state: "open",
        }
        review.nextFindingId += 1
        review.findings.push(item)

        return { ok: true, route: `/${review.id}`, summary: `recorded ${severity} finding #${item.id} on ${perspectiveName}` }
      }

      if (handle === "answer") {
        const fid = typeof data.finding === "number" ? data.finding : Number(data.finding)
        const item = review.findings.find((f) => f.id === fid)

        if (!item) {
          return { ok: false, status: 422, reason: `finding #${String(data.finding)} not found` }
        }
        const nextState = typeof data.state === "string" ? data.state.trim().toLowerCase() : ""

        if (nextState !== "fixed" && nextState !== "disputed") {
          return { ok: false, status: 422, reason: "answer state must be fixed or disputed — only the reviewer may close a finding" }
        }
        const text = typeof data.text === "string" ? data.text.trim() : ""

        if (!text) {
          return { ok: false, status: 422, reason: "answer text is required" }
        }
        item.state = nextState as FindingState
        item.answer = {
          by: typeof data.by === "string" && data.by.trim() ? data.by.trim() : "builder",
          text,
          at: new Date().toISOString(),
        }

        return { ok: true, route: `/${review.id}`, summary: `answered finding #${item.id} (${nextState})` }
      }

      if (handle === "resolve") {
        const fid = typeof data.finding === "number" ? data.finding : Number(data.finding)
        const item = review.findings.find((f) => f.id === fid)

        if (!item) {
          return { ok: false, status: 422, reason: `finding #${String(data.finding)} not found` }
        }
        const nextState = typeof data.state === "string" ? data.state.trim().toLowerCase() : ""

        if (nextState !== "closed" && nextState !== "open") {
          return { ok: false, status: 422, reason: "resolve state must be closed or open" }
        }
        item.state = nextState as FindingState
        if (nextState === "closed") {
          item.closedBy = typeof data.by === "string" && data.by.trim() ? data.by.trim() : item.perspective
          item.closedNote = typeof data.note === "string" ? data.note.trim() : ""
        } else {
          delete item.closedBy
          delete item.closedNote
        }

        return { ok: true, route: `/${review.id}`, summary: `${nextState} finding #${item.id}` }
      }

      if (handle === "sign") {
        const perspectiveName = typeof data.perspective === "string" ? data.perspective.trim().toLowerCase() : ""
        const perspective = review.perspectives.find((p) => p.name === perspectiveName)

        if (!perspective) {
          return { ok: false, status: 422, reason: `perspective "${perspectiveName}" not found` }
        }
        const note = typeof data.note === "string" ? data.note.trim() : ""

        if (!note) {
          return { ok: false, status: 422, reason: "signature note is required — say what you read" }
        }
        const head =
          typeof data.head === "string" && data.head.trim()
            ? data.head.trim()
            : state.gitHead ?? review.head
        review.head = head
        perspective.signature = {
          by: typeof data.by === "string" && data.by.trim() ? data.by.trim() : perspectiveName,
          head,
          note,
          at: new Date().toISOString(),
        }
        const st = computeStanding(review, state.gitHead)

        return {
          ok: true,
          route: `/${review.id}`,
          summary: `signed ${perspectiveName} on ${head} (${st.complete ? `score ${st.score}` : st.said})`,
        }
      }

      return { ok: false, status: 422, reason: `unknown handle "${handle}"` }
    },

    dump(): unknown {
      return JSON.parse(JSON.stringify(state))
    },

    load(snapshot: unknown): void {
      if (!isRecord(snapshot) || !Array.isArray(snapshot.reviews)) {
        state = defaultState()

        return
      }
      state = {
        nextReviewId: typeof snapshot.nextReviewId === "number" ? snapshot.nextReviewId : 1,
        activeReviewId: typeof snapshot.activeReviewId === "number" ? snapshot.activeReviewId : null,
        ...(typeof snapshot.gitHead === "string" ? { gitHead: snapshot.gitHead } : {}),
        ...(typeof snapshot.gitBranch === "string" ? { gitBranch: snapshot.gitBranch } : {}),
        gitChangedFiles: Array.isArray(snapshot.gitChangedFiles)
          ? snapshot.gitChangedFiles.filter((x): x is string => typeof x === "string")
          : [],
        reviews: JSON.parse(JSON.stringify(snapshot.reviews)) as ReviewRecord[],
      }
    },
  }
}

if (typeof window !== "undefined") {
  window.__surface = createReviewSurface()

  if (!window.__SURFACE_HEADLESS) {
    void import("./ui/index.tsx").then(({ mountReviewUi }) => {
      mountReviewUi()
    })
  }
}
