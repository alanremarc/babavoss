// Audit, Settings, and SKILL.md panels of the showcase

const rowOf = ({ title, badge, detail }, esc) => `
        <div class="sc-ev-row">
          <div class="sc-ev-head"><span>${esc(title)}</span>${badge ? `<span class="sc-badge mono warn">${esc(badge)}</span>` : ""}</div>
          <div class="sc-ev-detail mono">${esc(detail)}</div>
        </div>`

export function renderHudModal(el, { workdir, workdirs, view, skill, onClose, onSelectWorkdir, onSelectView, esc }) {
  const { audit } = workdir

  const workdirOptions = workdirs
    .map(
      (w) =>
        `<button type="button" class="sc-pill-btn${w.id === workdir.id ? " active" : ""}" data-modal-ws="${esc(w.id)}"><span class="sc-ws-sq mono ${w.tone}">${esc(w.badge)}</span><span>${esc(w.name)}</span></button>`,
    )
    .join("")

  let bodyHtml = ""
  if (view === "audit") {
    const cellsHtml = audit.cells.map((c) => `<span class="sc-cell ${c}"></span>`).join("")
    const eventsHtml = audit.events.map((event) => rowOf(event, esc)).join("")
    const callsHtml = audit.hostCalls.map((call) => rowOf(call, esc)).join("")

    bodyHtml = `
      <div class="sc-modal-audit">
        <div class="sc-audit-head">
          <div>
            <span class="sc-audit-verdict"><span class="sc-ok-dot"></span>${audit.flagged === 0 ? "No event was refused" : `${audit.flagged} ${audit.flagged === 1 ? "event" : "events"} refused or in conflict, none since the last build`}</span>
          </div>
          <span class="mono sc-muted">${audit.ops} events · p95 ${audit.p95Ms} ms</span>
        </div>
        <div class="sc-strip">${cellsHtml}</div>
        <div class="sc-audit-cols">
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Events</span></div>
            ${eventsHtml}
          </div>
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Host calls</span></div>
            ${callsHtml}
          </div>
          <div class="sc-audit-pane">
            <div class="sc-col-cap mono"><span>Friction journal</span></div>
            <p class="sc-quote">“${esc(audit.journal.text)}”</p>
            <p class="sc-quote-meta mono">${esc(audit.journal.about)}</p>
          </div>
        </div>
      </div>`
  } else if (view === "skill" && skill) {
    const usesHtml = skill.uses
      .map((use, idx) => `<div class="sc-pw-row"><span class="sc-pw-idx mono">0${idx + 1}</span><span>${esc(use)}</span></div>`)
      .join("")
    bodyHtml = `
      <div class="sc-modal-settings">
        <div class="sc-set-section">
          <div class="sc-col-cap mono"><span>SKILL.md · ${esc(skill.title)}</span><span>${skill.ui ? "Instructions + program" : "Instructions only"}</span></div>
          <p class="sc-about-p">${esc(skill.summary)}</p>
          <div class="sc-pw-list">${usesHtml}</div>
        </div>
      </div>`
  } else {
    bodyHtml = `
      <div class="sc-modal-settings">
        <div class="sc-set-rows">
          <div class="sc-set-row"><span>Workdir</span><span class="mono">${esc(workdir.name)} · ${esc(workdir.domain)}</span></div>
          <div class="sc-set-row"><span>Location</span><span class="mono">${esc(workdir.branch)}</span></div>
          <div class="sc-set-row"><span>Start at login</span><span class="sc-badge mono ok">On</span></div>
          <div class="sc-set-row"><span>Appearance</span><span class="mono">System</span></div>
        </div>
      </div>`
  }

  el.innerHTML = `
    <div class="sc-modal-box">
      <div class="sc-modal-head">
        <div class="sc-modal-nav">
          <span class="sc-ws-sq mono ${workdir.tone}">${esc(workdir.badge)}</span>
          <strong class="sc-modal-ws">${esc(workdir.name)}</strong>
          <span class="sc-sep">/</span>
          ${skill && view === "skill" ? `<span>${esc(skill.title)}</span><span class="sc-sep">/</span>` : ""}
          <div class="sc-view-tabs mono">
            <button type="button" class="sc-vtab${view === "audit" ? " active" : ""}" data-modal-view="audit">Audit</button>
            <button type="button" class="sc-vtab${view === "settings" ? " active" : ""}" data-modal-view="settings">Settings</button>
            ${skill ? `<button type="button" class="sc-vtab${view === "skill" ? " active" : ""}" data-modal-view="skill">SKILL.md</button>` : ""}
          </div>
        </div>
        <div class="sc-modal-right">
          <div class="sc-ws-pills">${workdirOptions}</div>
          <button type="button" class="sc-modal-close" data-modal-close aria-label="Close modal">×</button>
        </div>
      </div>
      <div class="sc-modal-body">${bodyHtml}</div>
    </div>`

  el.querySelector("[data-modal-close]")?.addEventListener("click", onClose)
  el.querySelectorAll("[data-modal-ws]").forEach((b) => {
    b.addEventListener("click", () => onSelectWorkdir(b.dataset.modalWs))
  })
  el.querySelectorAll("[data-modal-view]").forEach((b) => {
    b.addEventListener("click", () => onSelectView(b.dataset.modalView))
  })
}
