// The interactive HUD on the landing page: two sessions you can use, and three examples

import { createInitialSessions, identiconSvg } from "./data/sessions.js"
import { WORKDIRS } from "./data/workdirs.js"
import { renderHudModal } from "./views/audit-modal.js"
import { renderCodeView } from "./views/code.js"
import { renderFinanceView } from "./views/finance.js"

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function renderTeaserView(el, session, { onJumpDemo }) {
  const { teaser } = session
  const actionsHtml = teaser.actions.map((h) => `<span class="st">- ${esc(h)}</span>`).join("\n  ")

  el.innerHTML = `
    <div class="sc-tv-head">
      <span class="sc-tv-title"><strong>${esc(session.title)}</strong> <span class="mono sc-muted">· ${esc(teaser.domain)} · gen ${session.gen}</span></span>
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
        <div class="sc-col-cap mono"><span>babavoss ${esc(session.sessionId)}</span><span>gen ${session.gen}</span></div>
        <pre class="sc-pre mono"><span class="m">facts:</span>
  <span class="hi">${esc(session.lastDiff)}</span>
<span class="m">actions:</span>
  ${actionsHtml}</pre>
      </div>
    </div>`

  el.querySelectorAll("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => onJumpDemo(btn.dataset.jump))
  })
}

export function mountShowcase(root, options = {}) {
  if (!root) return null
  const showChrome = options.showChrome !== false
  const onUrlChange = typeof options.onUrlChange === "function" ? options.onUrlChange : null

  const sessions = createInitialSessions()
  const state = {
    activeWorkdirId: "acme-api",
    selectedSkillId: "review",
    activeSessionId: null, // starts on the workdir with its sessions
    modal: null,
    menuOpen: false,
    filterQuery: "",
    // the workdirs of the two usable sessions start unfolded
    collapsedGroups: new Set(["studio-kit", "growth-desk", "cutroom"]),
  }

  root.classList.add("sc-root")
  root.innerHTML = `
    ${
      showChrome
        ? `<div class="sc-chrome mono">
      <span class="sc-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="sc-url" data-sc-url>localhost:7777/review-77b9</span>
      <span class="sc-hint">interactive preview</span>
    </div>`
        : ""
    }
    <div class="sc-stage" data-sc-stage>
      <div class="sc-wallpaper" data-sc-wallpaper></div>
      <div class="sc-session-layer" data-sc-session hidden></div>
      <div class="sc-modal-veil" data-sc-modal hidden></div>
      <div class="sc-sm-backdrop" data-sc-sm-backdrop hidden></div>
      <div class="sc-start-menu" data-sc-start-menu role="region" aria-label="Start menu" hidden>
        <div class="sc-sm-col sc-sm-ws">
          <div class="sc-sm-head"><span>Workdirs</span><span class="mono" data-sc-ws-count></span></div>
          <div class="sc-sm-list" data-sc-ws-list></div>
          <div class="sc-sm-filter">
            <span class="sc-search-glyph mono" aria-hidden="true">⌕</span>
            <input type="text" data-sc-ws-filter placeholder="Filter workdirs…" aria-label="Filter workdirs" spellcheck="false" autocomplete="off">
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
            <button type="button" class="sc-head-link" data-sc-open-pw>SKILL.md</button>
          </div>
          <div class="sc-sm-list" data-sc-tk-list></div>
          <button type="button" class="sc-sm-new" data-sc-new-session>Open session</button>
        </div>
      </div>
    </div>
    <div class="sc-bar" role="tablist" aria-label="Open sessions" data-sc-bar></div>`

  const urlEl = root.querySelector("[data-sc-url]")
  const wpEl = root.querySelector("[data-sc-wallpaper]")
  const sessionEl = root.querySelector("[data-sc-session]")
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
  const newSessionBtn = root.querySelector("[data-sc-new-session]")
  const barEl = root.querySelector("[data-sc-bar]")

  function getWorkdir(id = state.activeWorkdirId) {
    return WORKDIRS.find((w) => w.id === id) || WORKDIRS[0]
  }

  function getSession(sessionId) {
    return sessions.find((t) => t.sessionId === sessionId) || null
  }

  function focusSession(sessionId) {
    const t = getSession(sessionId)
    if (!t) return
    t.open = true
    state.activeWorkdirId = t.workdirId
    state.selectedSkillId = t.skillId
    state.activeSessionId = t.sessionId
    state.modal = null
    state.menuOpen = false
    state.collapsedGroups.delete(t.workdirId)
    render()
  }

  function openSkill(skillId) {
    const target = sessions.find((t) => t.skillId === skillId)
    if (target) {
      focusSession(target.sessionId)
    }
  }

  function renderDesktop() {
    const workdir = getWorkdir()
    const rows = sessions
      .filter((b) => b.workdirId === workdir.id)
      .map(
        (b) => `
        <button type="button" class="sc-wp-session" data-wp-session="${esc(b.sessionId)}">
          ${identiconSvg(b.sessionId, 28)}
          <span class="sc-wp-session-text"><strong>${esc(b.title)}</strong><span>${esc(b.lastChange)}</span></span>
          <span class="mono sc-muted">${esc(b.skill)}</span>
        </button>`,
      )
      .join("")

    wpEl.innerHTML = `
      <div class="sc-wp-workdir">
        <div class="sc-wp-foot mono"><span>${esc(workdir.name)}</span><span>${esc(workdir.branch)}</span></div>
        ${rows}
      </div>`

    wpEl.querySelectorAll("[data-wp-session]").forEach((btn) => {
      btn.addEventListener("click", () => focusSession(btn.dataset.wpSession))
    })
  }

  function renderActiveSession() {
    const session = state.activeSessionId ? getSession(state.activeSessionId) : null
    if (!session) {
      sessionEl.hidden = true
      sessionEl.innerHTML = ""

      return
    }
    sessionEl.hidden = false
    if (session.viewKind === "code") {
      renderCodeView(sessionEl, session, {
        esc,
        onMutate(diffLine) {
          session.gen += 1
          session.lastDiff = diffLine
          render()
        },
      })
    } else if (session.viewKind === "finance") {
      renderFinanceView(sessionEl, session, {
        esc,
        onMutate(diffLine) {
          session.gen += 1
          session.lastDiff = diffLine
          render()
        },
      })
    } else {
      renderTeaserView(sessionEl, session, { onJumpDemo: openSkill })
    }
  }

  function renderModal() {
    if (!state.modal) {
      modalEl.hidden = true
      modalEl.innerHTML = ""

      return
    }
    modalEl.hidden = false
    const workdir = getWorkdir()
    const skill = state.modal.skillId ? workdir.skills.find((s) => s.id === state.modal.skillId) || null : null
    renderHudModal(modalEl, {
      workdir,
      workdirs: WORKDIRS,
      view: state.modal.view,
      skill,
      esc,
      onClose() {
        state.modal = null
        render()
      },
      onSelectWorkdir(wsId) {
        state.activeWorkdirId = wsId
        if (state.modal.view === "skill") {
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

    const workdir = getWorkdir()
    const q = state.filterQuery.trim().toLowerCase()
    const filteredWorkdirs = WORKDIRS.filter(
      (w) => !q || w.name.toLowerCase().includes(q) || w.domain.toLowerCase().includes(q) || w.branch.toLowerCase().includes(q),
    )

    wsCountEl.textContent = q ? `${filteredWorkdirs.length}/${WORKDIRS.length}` : String(WORKDIRS.length)
    wsDomainEl.textContent = `${workdir.domain} · ${workdir.branch}`

    wsListEl.innerHTML = filteredWorkdirs
      .map((w) => {
        const openCount = sessions.filter((t) => t.workdirId === w.id && t.open).length
        const active = w.id === workdir.id

        return `
        <div class="sc-sm-row-wrap${active ? " active" : ""}">
          <button type="button" class="sc-sm-row" data-workdir="${esc(w.id)}">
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

    wsListEl.querySelectorAll("[data-workdir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeWorkdirId = btn.dataset.workdir
        const nextWs = getWorkdir()
        const firstUi = nextWs.skills.find((s) => s.ui) || nextWs.skills[0]
        state.selectedSkillId = firstUi.id
        render()
      })
    })
    wsListEl.querySelectorAll("[data-ws-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation()
        const [view, wsId] = btn.dataset.wsAct.split(":")
        state.activeWorkdirId = wsId
        state.menuOpen = false
        state.modal = { view }
        render()
      })
    })

    const activeSkill =
      workdir.skills.find((s) => s.id === state.selectedSkillId && s.ui) ||
      workdir.skills.find((s) => s.ui) ||
      workdir.skills[0]
    state.selectedSkillId = activeSkill.id
    skCountEl.textContent = String(workdir.skills.length)

    skListEl.innerHTML = workdir.skills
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
            <button type="button" class="sc-sm-ico" title="SKILL.md · ${esc(sk.title)}" data-sk-pw="${esc(sk.id)}">▤</button>
          </div>
        </div>`
      })
      .join("")

    skListEl.querySelectorAll("[data-sk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sk = workdir.skills.find((s) => s.id === btn.dataset.sk)
        if (!sk) return
        if (sk.ui) {
          state.selectedSkillId = sk.id
          render()
        } else {
          state.menuOpen = false
          state.modal = { view: "skill", skillId: sk.id }
          render()
        }
      })
    })
    skListEl.querySelectorAll("[data-sk-pw]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation()
        state.menuOpen = false
        state.modal = { view: "skill", skillId: btn.dataset.skPw }
        render()
      })
    })

    tkTitleEl.textContent = activeSkill.title
    newSessionBtn.textContent = `Open ${activeSkill.title}`
    const openCount = sessions.filter((t) => t.workdirId === workdir.id && t.skillId === activeSkill.id && t.open).length
    tkListEl.innerHTML = `<div class="sc-sm-empty">${
      openCount > 0 ? `${openCount} open in the bar below` : `${activeSkill.summary}`
    }</div>`
  }

  function renderBar() {
    const orderedWorkdirs = [
      WORKDIRS.find((w) => w.id === "acme-api"),
      WORKDIRS.find((w) => w.id === "ledger"),
      WORKDIRS.find((w) => w.id === "studio-kit"),
      WORKDIRS.find((w) => w.id === "growth-desk"),
      WORKDIRS.find((w) => w.id === "cutroom"),
    ].filter(Boolean)

    const groupsHtml = orderedWorkdirs
      .map((workdir) => {
        const openSessions = sessions.filter((t) => t.workdirId === workdir.id && t.open)
        if (openSessions.length === 0) return ""
        const collapsed = state.collapsedGroups.has(workdir.id)
        const hasActive = openSessions.some((t) => t.sessionId === state.activeSessionId)
        const tabsHtml = collapsed
          ? ""
          : openSessions
              .map(
                (t) => `
                <button type="button" class="sc-bar-tab${t.sessionId === state.activeSessionId ? " active" : ""}" data-bar-tab="${esc(t.sessionId)}" title="${esc(workdir.name)} · ${esc(t.title)} (${esc(t.sessionId)})">
                  ${identiconSvg(t.sessionId, 18)}
                  <span>${esc(t.title)}</span>
                </button>`,
              )
              .join("")

        return `
          <div class="sc-bar-group">
            <button type="button" class="sc-bar-ws${collapsed && hasActive ? " active" : ""}" data-bar-workdir="${esc(workdir.id)}" title="${esc(workdir.name)} (${esc(workdir.domain)}) · click to ${collapsed ? "expand" : "collapse"}">
              <span class="sc-ws-sq lg mono ${workdir.tone}">${esc(workdir.badge)}</span>
              ${collapsed ? `<span class="sc-bar-cnt mono">${openSessions.length}</span>` : ""}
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

    barEl.querySelectorAll("[data-bar-workdir]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const wsId = btn.dataset.barWorkdir
        const collapsing = !state.collapsedGroups.has(wsId)
        if (collapsing) {
          state.collapsedGroups.add(wsId)
          const active = state.activeSessionId ? getSession(state.activeSessionId) : null
          if (active && active.workdirId === wsId) {
            state.activeSessionId = null
          }
        } else {
          state.collapsedGroups.delete(wsId)
          state.activeWorkdirId = wsId
        }
        render()
      })
    })

    barEl.querySelectorAll("[data-bar-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.barTab
        state.menuOpen = false
        state.modal = null
        if (state.activeSessionId === id) {
          state.activeSessionId = null
          render()

          return
        }
        focusSession(id)
      })
    })

    barEl.querySelector("[data-bar-empty]")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        state.menuOpen = false
        state.modal = null
        state.activeSessionId = null
        render()
      }
    })
  }

  function renderUrl() {
    const page = state.modal && state.modal.view !== "skill" ? `-/${state.modal.view}` : state.activeSessionId || ""
    const nextUrl = `localhost:7777/${page}`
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
    renderActiveSession()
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
    state.modal = { view: "skill", skillId: state.selectedSkillId }
    render()
  })

  newSessionBtn.addEventListener("click", () => {
    const workdir = getWorkdir()
    const target =
      sessions.find((t) => t.workdirId === workdir.id && t.skillId === state.selectedSkillId) ||
      sessions.find((t) => t.workdirId === workdir.id)
    if (target) {
      focusSession(target.sessionId)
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
      const t = getSession("review-77b9")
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
      focusSession("review-77b9")
    },
    openBudget() {
      focusSession("budget-50d1")
    },
    openAudit(wsId = "acme-api") {
      state.activeWorkdirId = wsId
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
      state.activeSessionId = null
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
