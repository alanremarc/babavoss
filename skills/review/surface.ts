// Phase 1 Surface VM logic for the review skill: one read per role (all reviews, one review, a reviewer's desk, one finding), the UI's own read, and fixed score arithmetic

import type { ActContext, ActResult, HandleDescriptor, HostCapabilityClient, SurfaceGlobal, ViewSnapshot } from "../../sdk/contracts/index.ts"
import { UI_ROUTE } from "./routes.ts"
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
const AGENT_HANDLES = ["open_review", "sync_git", "account", "add_perspective", "finding", "answer", "resolve", "sign"]
// select_review only moves the browser UI's focus, so no agent read offers it.
const HANDLE_NAMES = [...AGENT_HANDLES, "select_review"]
const WEIGHTS_LINE = `${(Object.keys(WEIGHTS) as Severity[]).map((s) => `${s} ${WEIGHTS[s]}`).join(", ")}; counted until its reviewer closes it`
const DEFAULT_PERSPECTIVES: readonly { readonly name: string; readonly framing: string }[] = [
  { name: "security", framing: "Attacker reading boundaries, trust edges, and privilege escalation" },
  { name: "cleanliness", framing: "Maintainer reading structure, naming, invariants, and drift" },
  { name: "testing", framing: "Failure-first reader checking what specs actually prove and miss" },
  { name: "lean", framing: "Grounded cutter checking whether every file and concept earns its keep" },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function refuse(reason: string): ActResult {
  return { ok: false, status: 422, reason }
}

/** Names every required argument the caller left out, so one refusal closes every gap. */
function missing(handle: string, data: Record<string, unknown>, names: readonly string[]): string | null {
  const gaps = names.filter((name) => {
    const value = data[name]

    return value === undefined || value === null || (typeof value === "string" && value.trim() === "")
  })

  return gaps.length > 0 ? `${handle} needs ${gaps.map((g) => `${g}=`).join(", ")}` : null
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

  function reviewIds(): string {
    return state.reviews.map((r) => `#${r.id}`).join(", ")
  }

  function deskRoute(review: ReviewRecord, perspective: string): string {
    return `/${review.id}/perspectives/${perspective}`
  }

  function noPerspective(review: ReviewRecord, name: string): string {
    return `review #${review.id} has no perspective "${name}" — it has: ${review.perspectives.map((p) => p.name).join(", ")}`
  }

  function noFinding(review: ReviewRecord, raw: unknown): string {
    return `review #${review.id} has no finding #${String(raw)} — it has: ${review.findings.map((f) => `#${f.id}`).join(", ") || "none"}`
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

  const openReview: HandleDescriptor = {
    name: "open_review",
    description: "Start a review of the current change",
    params: {
      title: { type: "string", required: true, description: "Short summary of the change" },
      base: { type: "string", required: false, description: "Base ref (default: main)" },
      head: { type: "string", required: false, description: "Head tree/commit SHA" },
      perspectives: { type: "string", required: false, description: "Comma-separated names (default: security,cleanliness,testing,lean)" },
    },
  }
  const syncGit: HandleDescriptor = {
    name: "sync_git",
    description: "Read the tree as it is now; a signature on another tree turns stale",
    params: {
      base: { type: "string", required: false, description: "Base ref for the changed-file list" },
    },
  }

  // A handle offered on a review's own route names that review (and perspective) as the literal to pass.
  function accountHandle(id: string): HandleDescriptor {
    return {
      name: "account",
      description: "Builder: what changed, what was checked, what is unproved",
      params: { id: { type: id, required: id !== "number" }, text: { type: "string", required: true } },
    }
  }

  function addPerspectiveHandle(id: string): HandleDescriptor {
    return {
      name: "add_perspective",
      description: "Add a perspective before its reviewer starts",
      params: {
        id: { type: id, required: id !== "number" },
        name: { type: "string", required: true },
        framing: { type: "string", required: false },
      },
    }
  }

  function answerHandle(id: string, finding = "number"): HandleDescriptor {
    return {
      name: "answer",
      description: "Builder: answer a finding; it counts until its reviewer closes it",
      params: {
        id: { type: id, required: id !== "number" },
        finding: { type: finding, required: true },
        state: { type: "fixed|disputed", required: true },
        text: { type: "string", required: true },
        by: { type: "string", required: false },
      },
    }
  }

  function findingHandle(id: string, perspective = "string"): HandleDescriptor {
    return {
      name: "finding",
      description: "Record one failure at the line where it lives",
      params: {
        id: { type: id, required: id !== "number" },
        perspective: { type: perspective, required: true },
        severity: { type: "blocker|should|note", required: true },
        where: { type: "string", required: true, description: "File path and line/symbol" },
        summary: { type: "string", required: true },
        by: { type: "string", required: false },
      },
    }
  }

  function resolveHandle(id: string, finding = "number"): HandleDescriptor {
    return {
      name: "resolve",
      description: "Reviewer: close a finding once verified on the tree, or reopen it",
      params: {
        id: { type: id, required: id !== "number" },
        finding: { type: finding, required: true },
        state: { type: "closed|open", required: true },
        note: { type: "string", required: false },
        by: { type: "string", required: false },
      },
    }
  }

  function signHandle(id: string, perspective = "string"): HandleDescriptor {
    return {
      name: "sign",
      description: "Sign that this perspective read the tree as it is now",
      params: {
        id: { type: id, required: id !== "number" },
        perspective: { type: perspective, required: true },
        note: { type: "string", required: true },
        by: { type: "string", required: false },
        head: { type: "string", required: false },
      },
    }
  }

  function treeLine(): string | null {
    if (!state.gitHead) {
      return null
    }
    const files = state.gitChangedFiles.length

    return `${state.gitHead}${state.gitBranch ? ` on ${state.gitBranch}` : ""} · ${files} changed file${files === 1 ? "" : "s"}`
  }

  function standingLine(review: ReviewRecord): string {
    const st = computeStanding(review, state.gitHead)
    const waiting = [
      st.unsigned.length > 0 ? `unsigned: ${st.unsigned.join(", ")}` : "",
      st.stale.length > 0 ? `stale: ${st.stale.join(", ")}` : "",
    ].filter(Boolean)

    return st.complete ? `score ${st.score}` : [`incomplete: ${st.said}`, ...waiting].join("; ")
  }

  function perspectiveLine(review: ReviewRecord, perspective: Perspective): string {
    const scored = scorePerspective(review, perspective, state.gitHead)

    if (!perspective.signature) {
      return "unsigned"
    }

    return `signed ${perspective.signature.head}${scored.stale ? " (stale)" : ""} · ${scored.sum}`
  }

  function findingLine(item: Finding, withPerspective: boolean): string {
    const head = [item.severity, withPerspective ? item.perspective : "", item.where, item.state].filter(Boolean).join(" · ")
    const answer = item.answer ? ` ← ${item.answer.by}: ${item.answer.text}` : ""

    return `${head} — ${item.summary}${answer}`
  }

  function findingFacts(items: readonly Finding[], withPerspective: boolean): Record<string, unknown> {
    return Object.fromEntries(items.map((f) => [`finding ${f.id}`, findingLine(f, withPerspective)]))
  }

  /** Facts are written in key order: the host prints them sorted, and a read is designed as it prints. */
  function ordered(facts: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.keys(facts).sort().map((k) => [k, facts[k]]))
  }

  function notFound(route: string, title: string, facts: Record<string, unknown>, links: readonly string[]): ViewSnapshot {
    return { route, title, facts: ordered(facts), handles: [], links }
  }

  /** `/`: every review in one line each. */
  function readAll(route: string): ViewSnapshot {
    return {
      route,
      title: `Reviews (${state.reviews.length})`,
      facts: ordered({
        ...Object.fromEntries(
          state.reviews.map((r) => {
            const open = r.findings.filter((f) => f.state !== "closed").length

            return [`review ${r.id}`, `${r.title} — ${standingLine(r)} · ${open} of ${r.findings.length} findings open`]
          }),
        ),
        tree: treeLine(),
      }),
      handles: [openReview, syncGit],
      links: state.reviews.map((r) => `/${r.id}`),
    }
  }

  /** `/N`: one review as its convener and its builder read it. */
  function readReview(route: string, review: ReviewRecord): ViewSnapshot {
    const id = String(review.id)

    return {
      route,
      title: `Review #${review.id}: ${review.title}`,
      facts: ordered({
        account: review.account || null,
        base: review.base,
        ...findingFacts(review.findings, true),
        ...Object.fromEntries(review.perspectives.map((p) => [`perspective ${p.name}`, perspectiveLine(review, p)])),
        rule: RULE,
        standing: standingLine(review),
        tree: treeLine(),
      }),
      handles: [
        accountHandle(id),
        ...(review.findings.length > 0 ? [answerHandle(id)] : []),
        addPerspectiveHandle(id),
        syncGit,
      ],
      links: [
        ...review.perspectives.map((p) => `/${review.id}/perspectives/${p.name}`),
        ...review.findings.map((f) => `/${review.id}/findings/${f.id}`),
      ],
    }
  }

  /** `/N/perspectives/NAME`: a reviewer's desk, holding its own findings and no other perspective's. */
  function readDesk(route: string, review: ReviewRecord, perspective: Perspective): ViewSnapshot {
    const id = String(review.id)
    const own = review.findings.filter((f) => f.perspective === perspective.name)
    const scored = scorePerspective(review, perspective, state.gitHead)
    const signature = perspective.signature
    const files = state.gitChangedFiles

    return {
      route,
      title: `Review #${review.id} as ${perspective.name}: ${review.title}`,
      facts: ordered({
        account: review.account || null,
        base: review.base,
        changed: files.length > 0 ? `${files.slice(0, 40).join(", ")}${files.length > 40 ? ` +${files.length - 40} more` : ""}` : null,
        ...findingFacts(own, false),
        framing: perspective.framing,
        score: scored.sum,
        signature: signature ? `${signature.head}${scored.stale ? " (stale)" : ""} by ${signature.by} — ${signature.note}` : null,
        tree: treeLine(),
        weights: WEIGHTS_LINE,
      }),
      handles: [
        findingHandle(id, perspective.name),
        ...(own.length > 0 ? [resolveHandle(id)] : []),
        signHandle(id, perspective.name),
        syncGit,
      ],
      links: own.map((f) => `/${review.id}/findings/${f.id}`),
    }
  }

  /** `/N/findings/K`: one finding whole, with its answer and its close. */
  function readFinding(route: string, review: ReviewRecord, item: Finding): ViewSnapshot {
    const id = String(review.id)

    return {
      route,
      title: `Review #${review.id} finding #${item.id}: ${item.severity}, ${item.state}`,
      facts: ordered({
        answer: item.answer ? `${item.answer.by}: ${item.answer.text}` : null,
        by: item.by,
        closed: item.state === "closed" ? `${item.closedBy ?? item.perspective}${item.closedNote ? `: ${item.closedNote}` : ""}` : null,
        perspective: item.perspective,
        severity: item.severity,
        state: item.state,
        summary: item.summary,
        where: item.where,
      }),
      handles: [answerHandle(id, String(item.id)), resolveHandle(id, String(item.id))],
      links: [`/${review.id}/perspectives/${item.perspective}`],
    }
  }

  /** `/ui`: the whole state for the browser UI, and every handle it may call. */
  function readUi(route: string): ViewSnapshot {
    const focused = state.reviews.find((r) => r.id === state.activeReviewId)

    return {
      route,
      title: focused ? `Review #${focused.id}: ${focused.title}` : `Reviews (${state.reviews.length})`,
      facts: {
        rule: RULE,
        weights: WEIGHTS,
        gitHead: state.gitHead ?? null,
        gitBranch: state.gitBranch ?? null,
        gitChangedFiles: state.gitChangedFiles,
        activeReviewId: focused?.id ?? null,
        active: focused ? reviewSummary(focused) : null,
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
      handles: [
        openReview,
        syncGit,
        ...(state.reviews.length > 0
          ? [{ name: "select_review", description: "Quietly focus a review by id", params: { id: { type: "number", required: true } } }]
          : []),
        ...(focused
          ? [accountHandle("number"), addPerspectiveHandle("number"), findingHandle("number"), signHandle("number")]
          : []),
        ...(focused && focused.findings.length > 0 ? [answerHandle("number"), resolveHandle("number")] : []),
      ],
      links: state.reviews.map((r) => `/${r.id}`),
    }
  }

  return {
    view(route: string): ViewSnapshot {
      const normalized = route.startsWith("/") ? route : `/${route}`
      const parts = normalized.split("/").filter(Boolean)
      const all = state.reviews.map((r) => `/${r.id}`)

      if (parts.length === 0) {
        return readAll(normalized)
      }
      if (normalized === UI_ROUTE) {
        return readUi(normalized)
      }

      const review = /^\d+$/.test(parts[0] ?? "") ? state.reviews.find((r) => r.id === Number(parts[0])) : undefined

      if (!review) {
        return notFound(normalized, `No read at ${normalized}`, { reads: "/, /N, /N/perspectives/NAME, /N/findings/K" }, all)
      }
      if (parts.length === 1) {
        return readReview(normalized, review)
      }
      if (parts[1] === "perspectives" && parts.length === 3) {
        const name = decodeURIComponent(parts[2] ?? "").toLowerCase()
        const perspective = review.perspectives.find((p) => p.name === name)

        return perspective
          ? readDesk(normalized, review, perspective)
          : notFound(
              normalized,
              `Review #${review.id} has no perspective "${name}"`,
              { perspectives: review.perspectives.map((p) => p.name).join(", ") },
              review.perspectives.map((p) => `/${review.id}/perspectives/${p.name}`),
            )
      }
      if (parts[1] === "findings" && parts.length === 3) {
        const item = review.findings.find((f) => f.id === Number(parts[2]))

        return item
          ? readFinding(normalized, review, item)
          : notFound(
              normalized,
              `Review #${review.id} has no finding #${parts[2] ?? ""}`,
              { findings: review.findings.map((f) => `#${f.id}`).join(", ") || null },
              [`/${review.id}`],
            )
      }

      return notFound(normalized, `No read at ${normalized}`, { reads: "/, /N, /N/perspectives/NAME, /N/findings/K" }, all)
    },

    async act(handle: string, payload?: unknown, context?: ActContext): Promise<ActResult> {
      const routeDefaults: Record<string, unknown> = {}
      if (context?.route) {
        const parts = context.route.replace(/^\/+/, "").split("/").filter(Boolean)
        if (/^\d+$/.test(parts[0] ?? "")) {
          routeDefaults.id = Number(parts[0])
          if (parts[1] === "perspectives" && parts[2]) {
            routeDefaults.perspective = decodeURIComponent(parts[2]).toLowerCase()
          } else if (parts[1] === "findings" && /^\d+$/.test(parts[2] ?? "")) {
            routeDefaults.finding = Number(parts[2])
          }
        }
      }
      const data: Record<string, unknown> = { ...routeDefaults, ...(isRecord(payload) ? payload : {}) }

      if (!HANDLE_NAMES.includes(handle)) {
        return refuse(`no handle "${handle}" — this task has: ${AGENT_HANDLES.join(", ")}`)
      }

      if (handle === "open_review") {
        const gap = missing(handle, data, ["title"])

        if (gap) {
          return refuse(gap)
        }
        const title = String(data.title).trim()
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
          return refuse(`no review #${String(data.id)} — reviews: ${reviewIds()}`)
        }
        state.activeReviewId = target.id

        return { ok: true, quiet: true, route: UI_ROUTE, summary: `selected review #${target.id}` }
      }

      if (handle === "sync_git") {
        const bridge = getHost()

        if (!bridge) {
          return refuse("host.exec is unavailable here: the tree cannot be read")
        }
        try {
          const headRes = await bridge.exec({ command: "git", args: ["rev-parse", "--short", "HEAD"], label: "Read git state", kind: "read" })
          const branchRes = await bridge.exec({ command: "git", args: ["rev-parse", "--abbrev-ref", "HEAD"], label: "Read git state", kind: "read" })
          const statusRes = await bridge.exec({ command: "git", args: ["status", "--porcelain"], label: "Read git state", kind: "read" })
          const shortHead = headRes.stdout.trim()
          const dirty = statusRes.stdout.trim().length > 0
          state.gitHead = shortHead ? (dirty ? `${shortHead}-dirty` : shortHead) : undefined
          state.gitBranch = branchRes.stdout.trim() || undefined

          const base = typeof data.base === "string" && data.base.trim() ? data.base.trim() : "HEAD"
          const diffArgs = base === "HEAD" ? ["status", "--porcelain"] : ["diff", "--name-only", base]
          const diffRes = await bridge.exec({ command: "git", args: diffArgs, label: "Read changed files", kind: "read" })
          state.gitChangedFiles = diffRes.stdout
            .split(/\r?\n/)
            .map((line) => (base === "HEAD" ? line.slice(3).trim() : line.trim()))
            .filter(Boolean)

          const stale = state.reviews.flatMap((r) =>
            computeStanding(r, state.gitHead).stale.map((name) => `#${r.id} ${name}`),
          )

          return {
            ok: true,
            summary: `tree is ${treeLine() ?? "unknown"}${stale.length > 0 ? ` — stale: ${stale.join(", ")}` : ""}`,
          }
        } catch (err) {
          return refuse(`git could not be read: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      const review = findReview(data.id)

      if (!review) {
        return refuse(
          state.reviews.length === 0
            ? `${handle} needs a review: none is open yet (open_review title=)`
            : `no review #${String(data.id)} — reviews: ${reviewIds()}`,
        )
      }

      if (handle === "account") {
        const gap = missing(handle, data, ["text"])

        if (gap) {
          return refuse(gap)
        }
        review.account = String(data.text).trim()

        return { ok: true, route: `/${review.id}`, summary: `updated builder account on review #${review.id}` }
      }

      if (handle === "add_perspective") {
        const name = typeof data.name === "string" ? data.name.trim().toLowerCase() : ""

        if (!name) {
          return refuse("add_perspective needs name=")
        }
        if (!/^[a-z0-9-]+$/.test(name)) {
          return refuse(`name "${name}" must be lowercase kebab-case (a-z, 0-9, -)`)
        }
        if (review.perspectives.some((p) => p.name === name)) {
          return refuse(`review #${review.id} already has perspective "${name}"`)
        }
        const framing = typeof data.framing === "string" && data.framing.trim() ? data.framing.trim() : `Independent ${name} reviewer`
        review.perspectives.push({ name, framing })

        return { ok: true, route: `/${review.id}`, summary: `added perspective ${name} — ${standingLine(review)}` }
      }

      if (handle === "finding") {
        const gap = missing(handle, data, ["perspective", "severity", "where", "summary"])

        if (gap) {
          return refuse(gap)
        }
        const perspectiveName = String(data.perspective).trim().toLowerCase()
        const perspective = review.perspectives.find((p) => p.name === perspectiveName)

        if (!perspective) {
          return refuse(noPerspective(review, perspectiveName))
        }
        const severity = String(data.severity).trim().toLowerCase()

        if (!VALID_SEVERITIES.has(severity)) {
          return refuse(`severity "${severity}" is not one of blocker, should, note`)
        }
        const where = String(data.where).trim()
        const summary = String(data.summary).trim()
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

        return {
          ok: true,
          route: deskRoute(review, perspectiveName),
          summary: `finding #${item.id} recorded (${severity}, ${perspectiveName}) — ${perspectiveName}: ${perspective.signature ? scorePerspective(review, perspective, state.gitHead).sum : "unsigned"}`,
        }
      }

      if (handle === "answer") {
        const gap = missing(handle, data, ["finding", "state", "text"])

        if (gap) {
          return refuse(gap)
        }
        const item = review.findings.find((f) => f.id === Number(data.finding))

        if (!item) {
          return refuse(noFinding(review, data.finding))
        }
        const nextState = String(data.state).trim().toLowerCase()

        if (nextState !== "fixed" && nextState !== "disputed") {
          return refuse(`answer state "${nextState}" is not fixed or disputed: only ${item.perspective} closes finding #${item.id} (resolve)`)
        }
        const text = String(data.text).trim()
        item.state = nextState as FindingState
        item.answer = {
          by: typeof data.by === "string" && data.by.trim() ? data.by.trim() : "builder",
          text,
          at: new Date().toISOString(),
        }

        return {
          ok: true,
          route: `/${review.id}`,
          summary: `finding #${item.id} answered ${nextState} — it counts until ${item.perspective} closes it`,
        }
      }

      if (handle === "resolve") {
        const gap = missing(handle, data, ["finding", "state"])

        if (gap) {
          return refuse(gap)
        }
        const item = review.findings.find((f) => f.id === Number(data.finding))

        if (!item) {
          return refuse(noFinding(review, data.finding))
        }
        const nextState = String(data.state).trim().toLowerCase()

        if (nextState !== "closed" && nextState !== "open") {
          return refuse(`resolve state "${nextState}" is not closed or open`)
        }
        item.state = nextState as FindingState
        if (nextState === "closed") {
          item.closedBy = typeof data.by === "string" && data.by.trim() ? data.by.trim() : item.perspective
          item.closedNote = typeof data.note === "string" ? data.note.trim() : ""
        } else {
          delete item.closedBy
          delete item.closedNote
        }

        const owner = review.perspectives.find((p) => p.name === item.perspective)

        return {
          ok: true,
          route: deskRoute(review, item.perspective),
          summary: `finding #${item.id} ${nextState === "closed" ? "closed" : "reopened"}${owner ? ` — ${owner.name}: ${owner.signature ? scorePerspective(review, owner, state.gitHead).sum : "unsigned"}` : ""}`,
        }
      }

      if (handle === "sign") {
        const gap = missing(handle, data, ["perspective", "note"])

        if (gap) {
          return refuse(gap)
        }
        const perspectiveName = String(data.perspective).trim().toLowerCase()
        const perspective = review.perspectives.find((p) => p.name === perspectiveName)

        if (!perspective) {
          return refuse(noPerspective(review, perspectiveName))
        }
        const note = String(data.note).trim()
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
        return {
          ok: true,
          route: deskRoute(review, perspectiveName),
          summary: `${perspectiveName} signed ${head} — review #${review.id}: ${standingLine(review)}`,
        }
      }

      return refuse(`no handle "${handle}"`)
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
}
