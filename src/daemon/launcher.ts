// Minimal HTML Launcher UI served at http://localhost:<port>/ for human-first skill opening

import type { ApiSkillSummary } from "../contracts/index.ts"

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function renderLauncherHtml(
  session: string,
  port: number,
  skills: readonly ApiSkillSummary[],
): string {
  const rows = skills.length === 0
    ? `<p class="empty">No skills discovered yet. Add a skill with <code>surface.json</code> under <code>skills/</code>.</p>`
    : skills
        .map((skill) => {
          const openUrl = `http://${skill.name}.${session}.localhost:${port}/`
          const fallbackUrl = `/__open/${encodeURIComponent(session)}/${encodeURIComponent(skill.name)}`
          const kindBadge = skill.hasUi ? "visual" : "script"

          return `<article class="card">
  <div class="card-head">
    <div>
      <h2>${escapeHtml(skill.name)}</h2>
      <p class="desc">${escapeHtml(skill.description)}</p>
    </div>
    <div class="badges">
      <span class="badge badge-${skill.owner}">${escapeHtml(skill.owner)}</span>
      <span class="badge">${kindBadge}</span>
      <span class="badge">${escapeHtml(skill.mode)}</span>
      <span class="badge">gen ${skill.gen}</span>
    </div>
  </div>
  <div class="card-foot">
    <span class="hash">sha256: ${escapeHtml(skill.bundleSha256.slice(0, 16))}</span>
    <div class="actions">
      <a class="btn" href="${escapeHtml(openUrl)}">Open Surface</a>
      <a class="btn btn-muted" href="${escapeHtml(fallbackUrl)}">Redirect</a>
    </div>
  </div>
</article>`
        })
        .join("\n")

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Surface OS — Launcher (${escapeHtml(session)})</title>
  <style>
    :root { color-scheme: dark; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
    body { margin: 0; background: #0e1015; color: #e8ecf2; }
    main { max-width: 820px; margin: 0 auto; padding: 32px 20px; }
    header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #222733; padding-bottom: 14px; margin-bottom: 24px; }
    h1 { font-size: 20px; margin: 0; letter-spacing: -0.02em; }
    .meta { color: #8c96a8; font-size: 13px; }
    .grid { display: grid; gap: 14px; }
    .card { background: #151922; border: 1px solid #252b38; border-radius: 10px; padding: 16px 18px; }
    .card-head { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
    h2 { margin: 0 0 4px; font-size: 16px; }
    .desc { margin: 0; color: #9ea8b8; font-size: 13px; }
    .badges { display: flex; gap: 6px; flex-wrap: wrap; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; background: #202635; color: #c4cde0; border: 1px solid #2e374b; }
    .badge-browser { background: #17332a; color: #6ee7b7; border-color: #235342; }
    .badge-headless { background: #2d2615; color: #fcd34d; border-color: #52431d; }
    .card-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; padding-top: 12px; border-top: 1px solid #1f2532; }
    .hash { font-family: ui-monospace, SFMono-Regular, monospace; font-size: 12px; color: #7e889b; }
    .actions { display: flex; gap: 8px; }
    .btn { text-decoration: none; font-size: 13px; font-weight: 500; padding: 7px 12px; border-radius: 7px; background: #3b82f6; color: #fff; }
    .btn:hover { background: #2563eb; }
    .btn-muted { background: #222938; color: #c9d2e3; }
    .btn-muted:hover { background: #2d364a; }
    .empty { color: #8c96a8; }
  </style>
</head>
<body>
  <main>
    <header>
      <h1>Surface OS</h1>
      <div class="meta">session: <strong>${escapeHtml(session)}</strong> · 127.0.0.1:${port}</div>
    </header>
    <section class="grid">
      ${rows}
    </section>
  </main>
</body>
</html>
`
}
