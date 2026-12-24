// Example sessions for the showcase: a review and a budget you can use, and three that only show what else is possible

function hashSeed(input) {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }

  return hash >>> 0
}

export function identiconSvg(sessionId, size = 18) {
  const hash = hashSeed(sessionId)
  const hue = hash % 360
  const cells = []
  let bits = hash ^ hashSeed(`${sessionId}:grid`)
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

export function createInitialSessions() {
  return [
    {
      sessionId: "review-77b9",
      workdirId: "acme-api",
      skillId: "review",
      title: "Rate limiter PR",
      skill: "Review",
      lastChange: "Agent · signed Lean · 4 min ago",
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
    {
      sessionId: "budget-50d1",
      workdirId: "ledger",
      skillId: "budget",
      title: "November budget",
      skill: "Budget",
      lastChange: "You · moved a charge to Groceries · yesterday",
      viewKind: "finance",
      open: true,
      gen: 6,
      lastDiff: "~ 1 uncategorized charge left ($43)",
      state: {
        closed: false,
        categories: [
          { id: "housing", name: "Housing & Utilities", spent: 1840, cap: 1900, status: "ok" },
          { id: "food", name: "Groceries & Dining", spent: 612, cap: 700, status: "ok" },
          { id: "tools", name: "Software & Cloud", spent: 148, cap: 160, status: "ok" },
          { id: "misc", name: "Unreviewed · Transit", spent: 43, cap: 120, status: "flagged" },
        ],
      },
    },
    {
      sessionId: "tokens-91a4",
      workdirId: "studio-kit",
      skillId: "tokens",
      title: "Dark mode colors",
      skill: "Tokens",
      lastChange: "You · made the accent lighter · 1 h ago",
      viewKind: "teaser",
      open: true,
      gen: 5,
      lastDiff: "~ APCA contrast check passed on 14/16 tokens",
      teaser: {
        domain: "Design",
        summary: "Tune the colors by hand while your agent checks the contrast of every pair.",
        actions: ["tune_token(id, lightness)", "audit_apca()", "export_css()"],
      },
    },
    {
      sessionId: "campaigns-33e7",
      workdirId: "growth-desk",
      skillId: "campaigns",
      title: "Launch week",
      skill: "Campaigns",
      lastChange: "Agent · drafted 3 posts · 20 min ago",
      viewKind: "teaser",
      open: true,
      gen: 4,
      lastDiff: "~ 3 channel drafts synced with UTM validation",
      teaser: {
        domain: "Social Media Marketing",
        summary: "A queue of posts for every channel. Nothing is scheduled while a link or an image is missing.",
        actions: ["draft_post(channel, copy)", "check_utms()", "schedule_queue()"],
      },
    },
    {
      sessionId: "cutlist-14b6",
      workdirId: "cutroom",
      skillId: "cutlist",
      title: "Episode 14",
      skill: "Cutlist",
      lastChange: "Agent · timed 4 scenes · Monday",
      viewKind: "teaser",
      open: true,
      gen: 8,
      lastDiff: "~ 4 scenes timed · -14 LUFS loudness check",
      teaser: {
        domain: "Video Creation",
        summary: "Every scene with its timing and B-roll. Rendering is offered only when nothing is missing.",
        actions: ["mark_scene(id, status)", "check_loudness()", "render_master()"],
      },
    },
  ]
}
