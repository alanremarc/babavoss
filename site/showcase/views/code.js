// Isolated Programming task view: multi-perspective code review desk with live finding resolution and sign-off gate.

export function renderCodeView(el, task, ctx) {
  const { state } = task
  const openItems = state.perspectives.filter((p) => p.status !== "signed")
  const canSign = openItems.length === 0 && !state.signed

  const rowsHtml = state.perspectives
    .map(
      (p) => `
      <button type="button" class="sc-row-btn${p.status !== "signed" ? " is-hi" : ""}" data-persp="${ctx.esc(p.id)}"${state.signed ? " disabled" : ""}>
        <span class="sc-row-main">
          <span class="sc-row-title">${ctx.esc(p.name)}</span>
          <span class="sc-row-sub">${ctx.esc(p.note)}</span>
        </span>
        <span class="sc-row-metric mono">${p.score}</span>
        <span class="sc-badge mono ${p.status === "signed" ? "ok" : "warn"}">${p.status}</span>
      </button>`,
    )
    .join("")

  const handles = state.signed
    ? `<span class="m">(none — review tree-signed)</span>`
    : `<span class="st">- answer(id, note)</span>\n  <span class="st">- resolve(id)</span>\n  ${
        canSign ? `<span class="ok">+ sign_tree(sha:"934df99")</span>` : `<span class="m"># sign_tree locked (${openItems.length} open)</span>`
      }`

  el.innerHTML = `
    <div class="sc-tv-head">
      <span class="sc-tv-title"><strong>${ctx.esc(task.title)}</strong> <span class="mono sc-muted">· ${ctx.esc(task.subtitle)} · gen ${task.gen}</span></span>
      <span class="sc-badge mono ${state.signed ? "ok" : openItems.length === 0 ? "ok" : "warn"}">${
        state.signed ? "signed" : openItems.length === 0 ? "ready to sign" : `${openItems.length} open finding`
      }</span>
    </div>
    <div class="sc-tv-grid">
      <div class="sc-tv-col">
        <div class="sc-col-cap mono"><span>Perspectives · click to resolve</span><span>Score</span></div>
        <div class="sc-list">${rowsHtml}</div>
        <div class="sc-tv-foot">
          <span class="mono sc-muted">${
            state.signed ? "Tree-bound signature recorded." : canSign ? "All perspectives green." : "Resolve open finding to unlock sign."
          }</span>
          <button type="button" class="sc-act-btn mono" data-act="sign"${canSign ? "" : " disabled"}>${state.signed ? "Signed" : "Sign review"}</button>
        </div>
      </div>
      <div class="sc-tv-col sc-agent-col">
        <div class="sc-col-cap mono"><span>baba ${ctx.esc(task.taskId)} /</span><span>gen ${task.gen}</span></div>
        <pre class="sc-pre mono"><span class="m">facts:</span>
  <span class="hi">${ctx.esc(task.lastDiff)}</span>
  <span class="${openItems.length === 0 ? "ok" : "st"}">open_findings: ${openItems.length}</span>
<span class="m">handles:</span>
  ${handles}</pre>
      </div>
    </div>`

  el.querySelectorAll("[data-persp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = state.perspectives.find((x) => x.id === btn.dataset.persp)
      if (!p || state.signed) return
      const resolving = p.status !== "signed"
      p.status = resolving ? "signed" : "open"
      p.score = resolving ? 100 : 88
      ctx.onMutate(`~ ${p.name.toLowerCase()}: ${resolving ? "finding resolved (100)" : "reopened (88)"}`)
    })
  })

  const signBtn = el.querySelector('[data-act="sign"]')
  if (signBtn) {
    signBtn.addEventListener("click", () => {
      if (!canSign) return
      state.signed = true
      ctx.onMutate('~ sign_tree: locked to commit "934df99"')
    })
  }
}
