// Audit, Settings, and Promptware panels of the showcase

export function renderStudioModal(el, { home, homes, view, skill, onClose, onSelectHome, onSelectView, esc }) {
  const { audit } = home

  const homeOptions = homes
    .map(
      (w) =>
        `<button type="button" class="sc-pill-btn${w.id === home.id ? " active" : ""}" data-modal-ws="${esc(w.id)}"><span class="sc-ws-sq mono ${w.tone}">${esc(w.badge)}</span><span>${esc(w.name)}</span></button>`,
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
            <span class="sc-audit-verdict"><span class="sc-ok-dot"></span>${audit.flagged === 0 ? "Nothing got in the way" : `${audit.flagged} ${audit.flagged === 1 ? "call" : "calls"} got in the way, none since the last build`}</span>
          </div>
          <span class="mono sc-muted">${audit.ops} calls · p95 ${audit.p95Ms} ms</span>
        </div>
        <div class="sc-strip">${cellsHtml}</div>
        <div class="sc-audit-cols">
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Agent journal</span></div>
            <p class="sc-quote">“${esc(audit.journal.quote)}”</p>
            <p class="sc-quote-meta mono">${esc(audit.journal.meta)}</p>
          </div>
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>What to fix</span></div>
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
          <div class="sc-col-cap mono"><span>SKILL.md · ${esc(skill.title)}</span><span>${skill.ui ? "Instructions + blueprint" : "Instructions only"}</span></div>
          <p class="sc-about-p">${esc(skill.summary)}</p>
          <div class="sc-pw-list">${framingsHtml}</div>
        </div>
      </div>`
  } else {
    bodyHtml = `
      <div class="sc-modal-settings">
        <div class="sc-layer-bar mono">
          <span class="sc-layer">User</span><span>›</span>
          <span class="sc-layer active">Home</span><span>›</span>
          <span class="sc-layer">Local</span>
          <span class="sc-layer-path">.baba/settings.json</span>
        </div>
        <div class="sc-set-rows">
          <div class="sc-set-row"><span>Home</span><span class="mono">${esc(home.name)} · ${esc(home.domain)}</span></div>
          <div class="sc-set-row"><span>Location</span><span class="mono">${esc(home.branch)}</span></div>
          <div class="sc-set-row"><span>Agent sends</span><span class="sc-badge mono ok">Ask me</span></div>
          <div class="sc-set-row"><span>Theme</span><span class="mono">Neutral · Dark</span></div>
        </div>
      </div>`
  }

  el.innerHTML = `
    <div class="sc-modal-box">
      <div class="sc-modal-head">
        <div class="sc-modal-nav">
          <span class="sc-ws-sq mono ${home.tone}">${esc(home.badge)}</span>
          <strong class="sc-modal-ws">${esc(home.name)}</strong>
          <span class="sc-sep">/</span>
          ${skill && view === "promptware" ? `<span>${esc(skill.title)}</span><span class="sc-sep">/</span>` : ""}
          <div class="sc-view-tabs mono">
            <button type="button" class="sc-vtab${view === "audit" ? " active" : ""}" data-modal-view="audit">Audit</button>
            <button type="button" class="sc-vtab${view === "settings" ? " active" : ""}" data-modal-view="settings">Settings</button>
            ${skill ? `<button type="button" class="sc-vtab${view === "promptware" ? " active" : ""}" data-modal-view="promptware">Promptware</button>` : ""}
          </div>
        </div>
        <div class="sc-modal-right">
          <div class="sc-ws-pills">${homeOptions}</div>
          <button type="button" class="sc-modal-close" data-modal-close aria-label="Close modal">×</button>
        </div>
      </div>
      <div class="sc-modal-body">${bodyHtml}</div>
    </div>`

  el.querySelector("[data-modal-close]")?.addEventListener("click", onClose)
  el.querySelectorAll("[data-modal-ws]").forEach((b) => {
    b.addEventListener("click", () => onSelectHome(b.dataset.modalWs))
  })
  el.querySelectorAll("[data-modal-view]").forEach((b) => {
    b.addEventListener("click", () => onSelectView(b.dataset.modalView))
  })
}
