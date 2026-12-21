// Isolated flat inset modal renderer for Audit, Settings, and Skill Promptware/About inside the mock Studio player.

export function buildPulseSvgPath(values, width = 160, height = 60) {
  if (!values || values.length < 2) return { line: "", area: "" }
  const min = Math.max(0, Math.min(...values) - 10)
  const span = Math.max(10, 100 - min)
  const pts = values.map((v, i) => ({
    x: (i / (values.length - 1)) * width,
    y: height - 6 - ((v - min) / span) * (height - 14),
  }))
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p = pts[i]
    const q = pts[i + 1]
    const mx = ((p.x + q.x) / 2).toFixed(1)
    d += ` C${mx},${p.y.toFixed(1)} ${mx},${q.y.toFixed(1)} ${q.x.toFixed(1)},${q.y.toFixed(1)}`
  }

  return {
    line: d,
    area: `${d} L${width},${height} L0,${height} Z`,
  }
}

export function renderStudioModal(el, { workspace, workspaces, view, skill, onClose, onSelectWorkspace, onSelectView, esc }) {
  const { audit } = workspace
  const { line, area } = buildPulseSvgPath(audit.curve, 160, 62)

  const wsOptions = workspaces
    .map(
      (w) =>
        `<button type="button" class="sc-pill-btn${w.id === workspace.id ? " active" : ""}" data-modal-ws="${esc(w.id)}"><span class="sc-ws-sq mono ${w.tone}">${esc(w.badge)}</span><span>${esc(w.name)}</span></button>`,
    )
    .join("")

  let bodyHtml = ""
  if (view === "audit") {
    const cellsHtml = audit.cells.map((c) => `<span class="sc-cell ${c}"></span>`).join("")
    const diagHtml = audit.diagnostics
      .map(
        (d) => `
        <div class="sc-diag-row">
          <div class="sc-diag-head"><span>${esc(d.name)}</span><span class="mono sc-warn">${esc(d.metric)}</span></div>
          <div class="sc-diag-fix">${esc(d.fix)}</div>
        </div>`,
      )
      .join("")

    bodyHtml = `
      <div class="sc-modal-audit">
        <div class="sc-audit-head">
          <div>
            <span class="sc-audit-pct mono">${audit.cleanPct}<span>% clean</span></span>
            <span class="sc-audit-verdict"><span class="sc-ok-dot"></span>${esc(audit.verdict)} · ↑ ${audit.trend} pts</span>
          </div>
          <span class="mono sc-muted">${audit.ops} ops · p95 ${audit.p95Ms} ms · ${audit.diffSavings}% diff savings</span>
        </div>
        <div class="sc-audit-graph">
          <svg viewBox="0 0 160 62" preserveAspectRatio="none">
            <defs>
              <linearGradient id="sc-amfill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#60A5FA" stop-opacity="0.18"/>
                <stop offset="100%" stop-color="#60A5FA" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <path d="${area}" fill="url(#sc-amfill)"/>
            <path d="${line}" fill="none" stroke="#60A5FA" stroke-width="1.75" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
          </svg>
        </div>
        <div class="sc-strip">${cellsHtml}</div>
        <div class="sc-audit-cols">
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Agent journal</span></div>
            <p class="sc-quote">“${esc(audit.journal.quote)}”</p>
            <p class="sc-quote-meta mono">${esc(audit.journal.meta)}</p>
          </div>
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Surface diagnostics</span></div>
            ${diagHtml}
          </div>
        </div>
      </div>`
  } else if (view === "promptware" && skill) {
    const framingsHtml = skill.framings
      .map((f, idx) => `<div class="sc-pw-row"><span class="sc-pw-idx mono">0${idx + 1}</span><span>${esc(f)}</span><span class="sc-badge mono ok">mapped</span></div>`)
      .join("")
    bodyHtml = `
      <div class="sc-modal-settings">
        <div class="sc-set-section">
          <div class="sc-col-cap mono"><span>SKILL.md · ${esc(skill.title)}</span><span>${skill.ui ? "Task + UI" : "Promptware only"}</span></div>
          <p class="sc-about-p">${esc(skill.summary)}</p>
          <div class="sc-pw-list">${framingsHtml}</div>
        </div>
      </div>`
  } else {
    bodyHtml = `
      <div class="sc-modal-settings">
        <div class="sc-layer-bar mono">
          <span class="sc-layer">User</span><span>›</span>
          <span class="sc-layer active">Workspace</span><span>›</span>
          <span class="sc-layer">Local</span>
          <span class="sc-layer-path">.baba/settings.json</span>
        </div>
        <div class="sc-set-rows">
          <div class="sc-set-row"><span>Workspace</span><span class="mono">${esc(workspace.name)} · ${esc(workspace.domain)}</span></div>
          <div class="sc-set-row"><span>Location</span><span class="mono">${esc(workspace.branch)}</span></div>
          <div class="sc-set-row"><span>Guardrails</span><span class="sc-badge mono ok">Audit first</span></div>
          <div class="sc-set-row"><span>Theme</span><span class="mono">Neutral · Dark</span></div>
        </div>
      </div>`
  }

  el.innerHTML = `
    <div class="sc-modal-box">
      <div class="sc-modal-head">
        <div class="sc-modal-nav">
          <span class="sc-ws-sq mono ${workspace.tone}">${esc(workspace.badge)}</span>
          <strong class="sc-modal-ws">${esc(workspace.name)}</strong>
          <span class="sc-sep">/</span>
          ${skill && view === "promptware" ? `<span>${esc(skill.title)}</span><span class="sc-sep">/</span>` : ""}
          <div class="sc-view-tabs mono">
            <button type="button" class="sc-vtab${view === "audit" ? " active" : ""}" data-modal-view="audit">Audit</button>
            <button type="button" class="sc-vtab${view === "settings" ? " active" : ""}" data-modal-view="settings">Settings</button>
            ${skill ? `<button type="button" class="sc-vtab${view === "promptware" ? " active" : ""}" data-modal-view="promptware">Promptware</button>` : ""}
          </div>
        </div>
        <div class="sc-modal-right">
          <div class="sc-ws-pills">${wsOptions}</div>
          <button type="button" class="sc-modal-close" data-modal-close aria-label="Close modal">×</button>
        </div>
      </div>
      <div class="sc-modal-body">${bodyHtml}</div>
    </div>`

  el.querySelector("[data-modal-close]")?.addEventListener("click", onClose)
  el.querySelectorAll("[data-modal-ws]").forEach((b) => {
    b.addEventListener("click", () => onSelectWorkspace(b.dataset.modalWs))
  })
  el.querySelectorAll("[data-modal-view]").forEach((b) => {
    b.addEventListener("click", () => onSelectView(b.dataset.modalView))
  })
}
