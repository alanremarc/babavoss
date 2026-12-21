// Pure mock task instances: 2 full interactive demos (Programming Review + Personal Finance Budget) plus imagination-provoking workspaces.

function hashSeed(input) {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

export function identiconSvg(taskId, size = 18) {
  const hash = hashSeed(taskId)
  const hue = hash % 360
  const cells = []
  let bits = hash ^ hashSeed(`${taskId}:grid`)
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) {
      bits = Math.imul(bits ^ (bits >>> 13), 2246822507) >>> 0
      if ((bits & 1) === 1) {
        cells.push([col + 1, row + 1])
        if (col < 2) {
          cells.push([5 - col, row + 1])
        }
      }
    }
  }
  if (cells.length < 6) {
    cells.push([3, 2], [3, 3], [3, 4], [2, 3], [4, 3])
  }
  const bg = `oklch(0.28 0.055 ${hue})`
  const fg = `oklch(0.80 0.145 ${hue})`
  const radius = size >= 18 ? 4 : 3
  const rects = cells.map(([x, y]) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${fg}"/>`).join("")

  return `<svg class="sc-px-av" width="${size}" height="${size}" viewBox="0 0 7 7" shape-rendering="crispEdges" aria-hidden="true" style="background:${bg};border-radius:${radius}px">${rects}</svg>`
}

export function createInitialTasks() {
  return [
    // Demonstrable UI #1 — Programming (acme-api · Review)
    {
      taskId: "t-pr77b9",
      workspaceId: "acme-api",
      skillId: "review",
      title: "Review",
      subtitle: "PR #418 · rate limiter",
      viewKind: "code",
      open: true,
      gen: 7,
      lastDiff: "~ cleanliness: 1 finding awaiting answer",
      state: {
        signed: false,
        perspectives: [
          { id: "sec", name: "Security", score: 100, status: "signed", note: "Token bucket isolated per tenant key." },
          { id: "clean", name: "Cleanliness", score: 88, status: "open", note: "middleware.go:94 — extract clock interface for deterministic tests." },
          { id: "test", name: "Testing", score: 100, status: "signed", note: "Zero flaky sleeps; race detector clean." },
          { id: "lean", name: "Lean", score: 98, status: "signed", note: "No new dependencies; +142/-38 net lines." },
        ],
      },
    },
    // Demonstrable UI #2 — Personal Finance (ledger · Budget)
    {
      taskId: "t-fn50d1",
      workspaceId: "ledger",
      skillId: "budget",
      title: "Budget",
      subtitle: "November close",
      viewKind: "finance",
      open: true,
      gen: 6,
      lastDiff: "~ 1 uncategorized charge left ($43)",
      state: {
        closed: false,
        envelopes: [
          { id: "housing", name: "Housing & Utilities", spent: 1840, cap: 1900, status: "ok" },
          { id: "food", name: "Groceries & Dining", spent: 612, cap: 700, status: "ok" },
          { id: "tools", name: "Software & Cloud", spent: 148, cap: 160, status: "ok" },
          { id: "misc", name: "Unreviewed · Transit", spent: 43, cap: 120, status: "flagged" },
        ],
      },
    },

    // Imagination-provoking workspaces (visible in taskbar groups & Start Menu without full mock UIs)
    {
      taskId: "t-ds91a4",
      workspaceId: "studio-kit",
      skillId: "tokens",
      title: "Tokens",
      subtitle: "Dark & Light OKLCH ramp",
      viewKind: "teaser",
      open: true,
      gen: 5,
      lastDiff: "~ APCA contrast check passed on 14/16 tokens",
      teaser: {
        domain: "Design",
        summary: "Live OKLCH token ramp and APCA contrast auditor — build any domain-specific skill UI like this with Baba VOSS.",
        handles: ["tune_token(id, lightness)", "audit_apca()", "export_css()"],
      },
    },
    {
      taskId: "t-sm33e7",
      workspaceId: "growth-desk",
      skillId: "campaigns",
      title: "Campaigns",
      subtitle: "v1.0 Launch Week",
      viewKind: "teaser",
      open: true,
      gen: 4,
      lastDiff: "~ 3 channel drafts synced with UTM validation",
      teaser: {
        domain: "Social Media Marketing",
        summary: "Cross-channel campaign queue with hook scoring and publish preconditions — same protocol, any workflow.",
        handles: ["draft_post(channel, copy)", "check_utms()", "schedule_queue()"],
      },
    },
    {
      taskId: "t-vd14b6",
      workspaceId: "cutroom",
      skillId: "cutlist",
      title: "Cutlist",
      subtitle: "Ep. 14 · 08:42 rough cut",
      viewKind: "teaser",
      open: true,
      gen: 8,
      lastDiff: "~ 4 scenes timed · -14 LUFS loudness check",
      teaser: {
        domain: "Video Creation",
        summary: "Frame-accurate scene cutlist, B-roll coverage tracker, and render gate — one skill per task.",
        handles: ["mark_scene(id, status)", "check_loudness()", "render_master()"],
      },
    },
  ]
}
