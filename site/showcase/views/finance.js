// The budget baba: envelopes with one charge to review, and closing the month once it is

export function renderFinanceView(el, baba, ctx) {
  const { state } = baba
  const flagged = state.envelopes.filter((e) => e.status !== "ok")
  const totalSpent = state.envelopes.reduce((sum, e) => sum + e.spent, 0)
  const totalCap = state.envelopes.reduce((sum, e) => sum + e.cap, 0)
  const canClose = flagged.length === 0 && !state.closed

  const rowsHtml = state.envelopes
    .map((env) => {
      const pct = Math.min(100, Math.round((env.spent / env.cap) * 100))
      const isFlag = env.status !== "ok"

      return `
      <button type="button" class="sc-row-btn${isFlag ? " is-hi" : ""}" data-env="${ctx.esc(env.id)}"${state.closed ? " disabled" : ""}>
        <span class="sc-row-main">
          <span class="sc-row-title">${ctx.esc(env.name)}</span>
          <span class="sc-meter"><span class="sc-meter-fill${isFlag ? " warn" : ""}" style="width:${pct}%"></span></span>
        </span>
        <span class="sc-row-metric mono">$${env.spent} / $${env.cap}</span>
        <span class="sc-badge mono ${isFlag ? "warn" : "ok"}">${isFlag ? "review" : "ok"}</span>
      </button>`
    })
    .join("")

  const actions = state.closed
    ? `<span class="m">(none, the month is closed)</span>`
    : `<span class="st">- categorise(id, envelope)</span>\n  ${
        canClose ? `<span class="ok">+ close_period(transfer_surplus:true)</span>` : `<span class="m"># close_period locked (${flagged.length} flagged)</span>`
      }`

  el.innerHTML = `
    <div class="sc-tv-head">
      <span class="sc-tv-title"><strong>${ctx.esc(baba.name)}</strong> <span class="mono sc-muted">· ${ctx.esc(baba.skill)} · gen ${baba.gen}</span></span>
      <span class="sc-badge mono ${state.closed ? "ok" : flagged.length === 0 ? "ok" : "warn"}">${
        state.closed ? "reconciled" : `$${totalCap - totalSpent} under cap`
      }</span>
    </div>
    <div class="sc-tv-grid">
      <div class="sc-tv-col">
        <div class="sc-col-cap mono"><span>Envelopes · click to verify</span><span>$${totalSpent} / $${totalCap}</span></div>
        <div class="sc-list">${rowsHtml}</div>
        <div class="sc-tv-foot">
          <span class="mono sc-muted">${
            state.closed ? "Surplus swept to savings." : canClose ? "All charges categorized." : "Verify flagged row to close period."
          }</span>
          <button type="button" class="sc-act-btn mono" data-act="close"${canClose ? "" : " disabled"}>${state.closed ? "Closed" : "Close period"}</button>
        </div>
      </div>
      <div class="sc-tv-col sc-agent-col">
        <div class="sc-col-cap mono"><span>baba ${ctx.esc(baba.babaId)} /</span><span>gen ${baba.gen}</span></div>
        <pre class="sc-pre mono"><span class="m">facts:</span>
  <span class="hi">${ctx.esc(baba.lastDiff)}</span>
  <span class="${flagged.length === 0 ? "ok" : "st"}">surplus: "$${totalCap - totalSpent}"</span>
<span class="m">actions:</span>
  ${actions}</pre>
      </div>
    </div>`

  el.querySelectorAll("[data-env]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const env = state.envelopes.find((x) => x.id === btn.dataset.env)
      if (!env || state.closed) return
      const nextOk = env.status !== "ok"
      env.status = nextOk ? "ok" : "flagged"
      ctx.onMutate(`~ ${env.id}: ${nextOk ? "verified ($" + env.spent + ")" : "marked for review"}`)
    })
  })

  const closeBtn = el.querySelector('[data-act="close"]')
  if (closeBtn) {
    closeBtn.addEventListener("click", () => {
      if (!canClose) return
      state.closed = true
      ctx.onMutate(`~ close_period: reconciled +$${totalCap - totalSpent} surplus`)
    })
  }
}
