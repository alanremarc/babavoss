// The interactive Studio on the landing page: two babas you can use, and three examples

import { createInitialBabas, identiconSvg } from "./data/babas.js"
import { HOMES } from "./data/homes.js"
import { renderStudioModal } from "./views/audit-modal.js"
import { renderCodeView } from "./views/code.js"
import { renderFinanceView } from "./views/finance.js"

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function renderTeaserView(el, baba, { onJumpDemo }) {
  const { teaser } = baba
  const actionsHtml = teaser.actions.map((h) => `<span class="st">- ${esc(h)}</span>`).join("\n  ")

  el.innerHTML = `
    <div class="sc-tv-head">
      <span class="sc-tv-title"><strong>${esc(baba.name)}</strong> <span class="mono sc-muted">· ${esc(teaser.domain)} · gen ${baba.gen}</span></span>
      <span class="sc-badge mono">example</span>
    </div>
    <div class="sc-tv-grid">
      <div class="sc-tv-col sc-teaser-col">
        <p class="sc-teaser-p">${esc(teaser.summary)}</p>
        <div class="sc-teaser-actions">
          <button type="button" class="sc-act-btn mono" data-jump="review">Try the review</button>
          <button type="button" class="sc-act-btn sc-act-ghost mono" data-jump="budget">Try the budget</button>
        </div>
      </div>
      <div class="sc-tv-col sc-agent-col">
        <div class="sc-col-cap mono"><span>baba ${esc(baba.babaId)} /</span><span>gen ${baba.gen}</span></div>
        <pre class="sc-pre mono"><span class="m">facts:</span>
  <span class="hi">${esc(baba.lastDiff)}</span>
<span class="m">actions:</span>
  ${actionsHtml}</pre>
      </div>
    </div>`

  el.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => onJumpDemo(btn.dataset.jump))
  })
}

export function mountStudioShowcase(root, options = {}) {
  if (!root) return null
  const showChrome = options.showChrome !== false
  const onUrlChange = typeof options.onUrlChange === "function" ? options.onUrlChange : null

  const babas = createInitialBabas()
  const state = {
    activeHomeId: "acme-api",
    selectedSkillId: "review",
    activeBabaId: null, // starts on the home with its babas
    modal: null,
    menuOpen: false,
    filterQuery: "",
    // the homes of the two usable babas start unfolded
    collapsedGroups: new Set(["studio-kit", "growth-desk", "cutroom"]),
  }

  root.classList.add("sc-root")
  root.innerHTML = `
    ${
      showChrome
        ? `<div class="sc-chrome mono">
      <span class="sc-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="sc-url" data-sc-url>localhost:7777/acme-api/babas/review-77b9</span>
      <span class="sc-hint">interactive preview</span>
    </div>`
        : ""
    }
    <div class="sc-stage" data-sc-stage>
      <div class="sc-wallpaper" data-sc-wallpaper></div>
      <div class="sc-baba-layer" data-sc-baba hidden></div>
      <div class="sc-modal-veil" data-sc-modal hidden></div>
      <div class="sc-sm-backdrop" data-sc-sm-backdrop hidden></div>
      <div class="sc-start-menu" data-sc-start-menu role="region" aria-label="Start menu" hidden>
        <div class="sc-sm-col sc-sm-ws">
          <div class="sc-sm-head"><span>Homes</span><span class="mono" data-sc-ws-count></span></div>
          <div class="sc-sm-list" data-sc-ws-list></div>
          <div class="sc-sm-filter">
            <span class="sc-search-glyph mono" aria-hidden="true">⌕</span>
            <input type="text" data-sc-ws-filter placeholder="Filter homes…" aria-label="Filter homes" spellcheck="false" autocomplete="off">
          </div>
        </div>
        <div class="sc-sm-col sc-sm-sk">
          <div class="sc-sm-head"><span>Skills</span><span class="mono" data-sc-sk-count></span></div>
          <div class="sc-sm-list" data-sc-sk-list></div>
          <div class="sc-sm-foot"><span class="mono sc-muted" data-sc-ws-domain></span></div>
        </div>
        <div class="sc-sm-col sc-sm-tk">
          <div class="sc-sm-head">
            <span data-sc-bb-title></span>
            <button type="button" class="sc-head-link" data-sc-open-pw>Promptware</button>
          </div>
          <div class="sc-sm-list" data-sc-tk-list></div>
          <button type="button" class="sc-sm-new" data-sc-new-baba>Open baba</button>
        </div>
      </div>
    </div>
    <div class="sc-bar" role="tablist" aria-label="Open babas" data-sc-bar></div>`

  const urlEl = root.querySelector("[data-sc-url]")
  const wpEl = root.querySelector("[data-sc-wallpaper]")
  const babaEl = root.querySelector("[data-sc-baba]")
  const modalEl = root.querySelector("[data-sc-modal]")
  const smBackdropEl = root.querySelector("[data-sc-sm-backdrop]")
  const smEl = root.querySelector("[data-sc-start-menu]")
  const wsCountEl = root.querySelector("[data-sc-ws-count]")
  const wsListEl = root.querySelector("[data-sc-ws-list]")
  const wsFilterEl = root.querySelector("[data-sc-ws-filter]")
  const wsDomainEl = root.querySelector("[data-sc-ws-domain]")
  const skCountEl = root.querySelector("[data-sc-sk-count]")
  const skListEl = root.querySelector("[data-sc-sk-list]")
  const tkTitleEl = root.querySelector("[data-sc-bb-title]")
  const tkListEl = root.querySelector("[data-sc-tk-list]")
  const openPwBtn = root.querySelector("[data-sc-open-pw]")
  const newBabaBtn = root.querySelector("[data-sc-new-baba]")
  const barEl = root.querySelector("[data-sc-bar]")

  function getHome(id = state.activeHomeId) {
    return HOMES.find((w) => w.id === id) || HOMES[0]
  }

  function getBaba(babaId) {
    return babas.find((t) => t.babaId === babaId) || null
  }

  function focusBaba(babaId) {
    const t = getBaba(babaId)
    if (!t) return
    t.open = true
    state.activeHomeId = t.homeId
    state.selectedSkillId = t.skillId
    state.activeBabaId = t.babaId
    state.modal = null
    state.menuOpen = false
    state.collapsedGroups.delete(t.homeId)
    render()
  }

  function openSkill(skillId) {
    const target = babas.find((t) => t.skillId === skillId)
    if (target) {
      focusBaba(target.babaId)
    }
  }

  function renderDesktop() {
    const home = getHome()
    const rows = babas
      .filter((b) => b.homeId === home.id)
      .map(
        (b) => `
        <button type="button" class="sc-wp-baba" data-wp-baba="${esc(b.babaId)}">
          ${identiconSvg(b.babaId, 28)}
          <span class="sc-wp-baba-text"><strong>${esc(b.name)}</strong><span>${esc(b.lastChange)}</span></span>
          <span class="mono sc-muted">${esc(b.skill)}</span>
        </button>`,
      )
      .join("")

    wpEl.innerHTML = `
      <div class="sc-wp-home">
        <div class="sc-wp-foot mono"><span>${esc(home.name)}</span><span>${esc(home.branch)}</span></div>
        ${rows}
      </div>`

    wpEl.querySelectorAll("[data-wp-baba]").forEach((btn) => {
      btn.addEventListener("click", () => focusBaba(btn.dataset.wpBaba))
    })
  }

  function renderActiveBaba() {
    const baba = state.activeBabaId ? getBaba(state.activeBabaId) : null
    if (!baba) {
      babaEl.hidden = true
      babaEl.innerHTML = ""

      return
    }
    babaEl.hidden = false
    if (baba.viewKind === "code") {
      renderCodeView(babaEl, baba, {
        esc,
        onMutate(diffLine) {
          baba.gen += 1
          baba.lastDiff = diffLine
          render()
        },
      })
    } else if (baba.viewKind === "finance") {
      renderFinanceView(babaEl, baba, {
        esc,
        onMutate(diffLine) {
          baba.gen += 1
          baba.lastDiff = diffLine
          render()
        },
      })
    } else {
      renderTeaserView(babaEl, baba, { onJumpDemo: openSkill })
    }
  }

  function renderModal() {
    if (!state.modal) {
      modalEl.hidden = true
      modalEl.innerHTML = ""

      return
    }
    modalEl.hidden = false
    const home = getHome()
    const skill = state.modal.skillId ? home.skills.find((s) => s.id === state.modal.skillId) || null : null
    renderStudioModal(modalEl, {
      home: home,
      homes: HOMES,
      view: state.modal.view,
      skill,
      esc,
      onClose() {
        state.modal = null
        render()
      },
      onSelectHome(wsId) {
        state.activeHomeId = wsId
        if (state.modal.view === "promptware") {
          state.modal = { view: "audit" }
        }
        render()
      },
      onSelectView(nextView) {
        state.modal = { ...state.modal, view: nextView }
        render()
      },
    })
  }

  function renderStartMenu() {
    smEl.hidden = !state.menuOpen
    smBackdropEl.hidden = !state.menuOpen
    if (!state.menuOpen) return

    const home = getHome()
    const q = state.filterQuery.trim().toLowerCase()
    const filteredHomes = HOMES.filter(
      (w) => !q || w.name.toLowerCase().includes(q) || w.domain.toLowerCase().includes(q) || w.branch.toLowerCase().includes(q),
    )

    wsCountEl.textContent = q ? `${filteredHomes.length}/${HOMES.length}` : String(HOMES.length)
    wsDomainEl.textContent = `${home.domain} · ${home.branch}`

    wsListEl.innerHTML = filteredHomes
      .map((w) => {
        const openCount = babas.filter((t) => t.homeId === w.id && t.open).length
        const active = w.id === home.id

        return `
        <div class="sc-sm-row-wrap${active ? " active" : ""}">
          <button type="button" class="sc-sm-row" data-home="${esc(w.id)}">
            <span class="sc-ws-sq mono ${w.tone}">${esc(w.badge)}</span>
            <span class="sc-sm-name">${esc(w.name)}</span>
            <span class="sc-sm-sub">${esc(w.domain)}</span>
            ${openCount > 0 ? `<span class="sc-sm-cnt mono">${openCount}</span>` : ""}
          </button>
          <div class="sc-sm-acts">
            <button type="button" class="sc-sm-ico" title="Audit · ${esc(w.name)}" data-ws-act="audit:${esc(w.id)}">∿</button>
            <button type="button" class="sc-sm-ico" title="Settings · ${esc(w.name)}" data-ws-act="settings:${esc(w.id)}">⚙</button>
          </div>
        </div>`
      })
      .join("")

    wsListEl.querySelectorAll("[data-home]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeHomeId = btn.dataset.home
        const nextWs = getHome()
        const firstUi = nextWs.skills.find((s) => s.ui) || nextWs.skills[0]
        state.selectedSkillId = firstUi.id
        render()
      })
    })
    wsListEl.querySelectorAll("[data-ws-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation()
        const [view, wsId] = btn.dataset.wsAct.split(":")
        state.activeHomeId = wsId
        state.menuOpen = false
        state.modal = { view }
        render()
      })
    })

    const activeSkill =
      home.skills.find((s) => s.id === state.selectedSkillId && s.ui) ||
      home.skills.find((s) => s.ui) ||
      home.skills[0]
    state.selectedSkillId = activeSkill.id
    skCountEl.textContent = String(home.skills.length)

    skListEl.innerHTML = home.skills
      .map((sk) => {
        const selected = sk.ui && sk.id === activeSkill.id

        return `
        <div class="sc-sm-row-wrap${selected ? " active" : ""}">
          <button type="button" class="sc-sm-row" data-sk="${esc(sk.id)}">
            <span class="sc-sk-dot${sk.ui ? "" : " dim"}" aria-hidden="true"></span>
            <span class="sc-sm-name">${esc(sk.title)}</span>
            ${sk.ui ? `<span class="sc-sm-cnt mono">›</span>` : ""}
          </button>
          <div class="sc-sm-acts">
            <button type="button" class="sc-sm-ico" title="Promptware · ${esc(sk.title)}" data-sk-pw="${esc(sk.id)}">▤</button>
          </div>
        </div>`
      })
      .join("")

    skListEl.querySelectorAll("[data-sk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sk = home.skills.find((s) => s.id === btn.dataset.sk)
        if (!sk) return
        if (sk.ui) {
          state.selectedSkillId = sk.id
          render()
        } else {
          state.menuOpen = false
          state.modal = { view: "promptware", skillId: sk.id }
          render()
        }
      })
    })
    skListEl.querySelectorAll("[data-sk-pw]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation()
        state.menuOpen = false
        state.modal = { view: "promptware", skillId: btn.dataset.skPw }
        render()
      })
    })

    tkTitleEl.textContent = activeSkill.title
    newBabaBtn.textContent = `Open ${activeSkill.title}`
    const openCount = babas.filter((t) => t.homeId === home.id && t.skillId === activeSkill.id && t.open).length
    tkListEl.innerHTML = `<div class="sc-sm-empty">${
      openCount > 0 ? `${openCount} open in the bar below` : `${activeSkill.summary}`
    }</div>`
  }

  function renderBar() {
    const orderedHomes = [
      HOMES.find((w) => w.id === "acme-api"),
      HOMES.find((w) => w.id === "ledger"),
      HOMES.find((w) => w.id === "studio-kit"),
      HOMES.find((w) => w.id === "growth-desk"),
      HOMES.find((w) => w.id === "cutroom"),
    ].filter(Boolean)

    const groupsHtml = orderedHomes
      .map((home) => {
        const openBabas = babas.filter((t) => t.homeId === home.id && t.open)
        if (openBabas.length === 0) return ""
        const collapsed = state.collapsedGroups.has(home.id)
        const hasActive = openBabas.some((t) => t.babaId === state.activeBabaId)
        const tabsHtml = collapsed
          ? ""
          : openBabas
              .map(
                (t) => `
                <button type="button" class="sc-bar-tab${t.babaId === state.activeBabaId ? " active" : ""}" data-bar-tab="${esc(t.babaId)}" title="${esc(home.name)} · ${esc(t.name)} (${esc(t.babaId)})">
                  ${identiconSvg(t.babaId, 18)}
                  <span>${esc(t.name)}</span>
                </button>`,
              )
              .join("")

        return `
          <div class="sc-bar-group">
            <button type="button" class="sc-bar-ws${collapsed && hasActive ? " active" : ""}" data-bar-home="${esc(home.id)}" title="${esc(home.name)} (${esc(home.domain)}) · click to ${collapsed ? "expand" : "collapse"}">
              <span class="sc-ws-sq lg mono ${home.tone}">${esc(home.badge)}</span>
              ${collapsed ? `<span class="sc-bar-cnt mono">${openBabas.length}</span>` : ""}
            </button>
            ${tabsHtml}
          </div>`
      })
      .join("")

    barEl.innerHTML = `
      <button type="button" class="sc-bar-start${state.menuOpen ? " active" : ""}" data-bar-start aria-label="Toggle Start menu" aria-expanded="${state.menuOpen}">⋯</button>
      <div class="sc-bar-scroll" data-bar-empty>${groupsHtml}</div>`

    barEl.querySelector("[data-bar-start]")?.addEventListener("click", () => {
      state.menuOpen = !state.menuOpen
      render()
    })

    barEl.querySelectorAll("[data-bar-home]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const wsId = btn.dataset.barHome
        const collapsing = !state.collapsedGroups.has(wsId)
        if (collapsing) {
          state.collapsedGroups.add(wsId)
          const active = state.activeBabaId ? getBaba(state.activeBabaId) : null
          if (active && active.homeId === wsId) {
            state.activeBabaId = null
          }
        } else {
          state.collapsedGroups.delete(wsId)
          state.activeHomeId = wsId
        }
        render()
      })
    })

    barEl.querySelectorAll("[data-bar-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.barTab
        state.menuOpen = false
        state.modal = null
        if (state.activeBabaId === id) {
          state.activeBabaId = null
          render()

          return
        }
        focusBaba(id)
      })
    })

    barEl.querySelector("[data-bar-empty]")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        state.menuOpen = false
        state.modal = null
        state.activeBabaId = null
        render()
      }
    })
  }

  function renderUrl() {
    const page = state.modal
      ? state.modal.view === "promptware" && state.modal.skillId
        ? `/skills/${state.modal.skillId}`
        : `/${state.modal.view}`
      : state.activeBabaId
        ? `/babas/${state.activeBabaId}`
        : ""
    const nextUrl = `localhost:7777/${state.activeHomeId}${page}`
    if (urlEl) {
      urlEl.textContent = nextUrl
    }
    if (onUrlChange) {
      onUrlChange(nextUrl)
    }
  }

  function render() {
    renderUrl()
    renderDesktop()
    renderActiveBaba()
    renderModal()
    renderStartMenu()
    renderBar()
  }

  smBackdropEl.addEventListener("click", () => {
    state.menuOpen = false
    render()
  })

  modalEl.addEventListener("click", (e) => {
    if (e.target === modalEl) {
      state.modal = null
      render()
    }
  })

  wsFilterEl.addEventListener("input", () => {
    state.filterQuery = wsFilterEl.value
    renderStartMenu()
  })

  openPwBtn.addEventListener("click", () => {
    state.menuOpen = false
    state.modal = { view: "promptware", skillId: state.selectedSkillId }
    render()
  })

  newBabaBtn.addEventListener("click", () => {
    const home = getHome()
    const target =
      babas.find((t) => t.homeId === home.id && t.skillId === state.selectedSkillId) ||
      babas.find((t) => t.homeId === home.id)
    if (target) {
      focusBaba(target.babaId)
    }
  })

  root.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return
    if (state.menuOpen) {
      state.menuOpen = false
      render()
    } else if (state.modal) {
      state.modal = null
      render()
    }
  })

  render()

  return {
    openSkill,
    openReview({ resolved = false } = {}) {
      const t = getBaba("review-77b9")
      if (!t) return
      const clean = t.state.perspectives.find((p) => p.id === "clean")
      if (clean && !t.state.signed) {
        clean.status = resolved ? "signed" : "open"
        clean.score = resolved ? 100 : 88
        t.gen = resolved ? 8 : 7
        t.lastDiff = resolved
          ? "~ cleanliness: finding resolved (100) · + sign_tree"
          : "~ cleanliness: 1 finding awaiting answer"
      }
      focusBaba("review-77b9")
    },
    openBudget() {
      focusBaba("budget-50d1")
    },
    openAudit(wsId = "acme-api") {
      state.activeHomeId = wsId
      state.menuOpen = false
      state.modal = { view: "audit" }
      render()
    },
    setStartMenu(open) {
      state.modal = null
      state.menuOpen = Boolean(open)
      render()
    },
    showDesktop() {
      state.activeBabaId = null
      state.modal = null
      state.menuOpen = false
      render()
    },
    toggleStartMenu() {
      state.modal = null
      state.menuOpen = !state.menuOpen
      render()
    },
  }
}
