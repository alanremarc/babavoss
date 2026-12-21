// Standalone Baba Studio Mock Shell Player: 2 live interactive task UIs (Review + Budget) + 3 imagination-provoking workspaces.

import { WORKSPACES } from "./data/workspaces.js"
import { createInitialTasks, identiconSvg } from "./data/tasks.js"
import { buildPulseSvgPath, renderStudioModal } from "./views/audit-modal.js"
import { renderCodeView } from "./views/code.js"
import { renderFinanceView } from "./views/finance.js"

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

function renderTeaserView(el, task, { onJumpDemo }) {
  const { teaser } = task
  const handlesHtml = teaser.handles.map((h) => `<span class="st">- ${esc(h)}</span>`).join("\n  ")

  el.innerHTML = `
    <div class="sc-tv-head">
      <span class="sc-tv-title"><strong>${esc(task.title)}</strong> <span class="mono sc-muted">· ${esc(teaser.domain)} · gen ${task.gen}</span></span>
      <span class="sc-badge mono">example workspace</span>
    </div>
    <div class="sc-tv-grid">
      <div class="sc-tv-col sc-teaser-col">
        <p class="sc-teaser-p">${esc(teaser.summary)}</p>
        <div class="sc-teaser-actions">
          <button type="button" class="sc-act-btn mono" data-jump="review">Try live Review UI</button>
          <button type="button" class="sc-act-btn sc-act-ghost mono" data-jump="budget">Try live Budget UI</button>
        </div>
      </div>
      <div class="sc-tv-col sc-agent-col">
        <div class="sc-col-cap mono"><span>baba ${esc(task.taskId)} /</span><span>gen ${task.gen}</span></div>
        <pre class="sc-pre mono"><span class="m">facts:</span>
  <span class="hi">${esc(task.lastDiff)}</span>
<span class="m">handles:</span>
  ${handlesHtml}</pre>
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

  const tasks = createInitialTasks()
  const state = {
    activeWorkspaceId: "acme-api",
    selectedSkillId: "review",
    activeTaskId: null, // Starts on Studio desktop wallpaper (monolith + ambient Audit Pulse + bottom taskbar)
    modal: null,
    menuOpen: false,
    filterQuery: "",
    // Keep the 2 live demo workspaces expanded in taskbar, the other 3 collapsed to provoke imagination
    collapsedGroups: new Set(["studio-kit", "growth-desk", "cutroom"]),
  }

  root.classList.add("sc-root")
  root.innerHTML = `
    ${
      showChrome
        ? `<div class="sc-chrome mono">
      <span class="sc-dots" aria-hidden="true"><span></span><span></span><span></span></span>
      <span class="sc-url" data-sc-url>localhost:7777/tasks/t-pr77b9</span>
      <span class="sc-hint">interactive preview</span>
    </div>`
        : ""
    }
    <div class="sc-stage" data-sc-stage>
      <div class="sc-wallpaper" data-sc-wallpaper></div>
      <div class="sc-task-layer" data-sc-task hidden></div>
      <div class="sc-modal-veil" data-sc-modal hidden></div>
      <div class="sc-sm-backdrop" data-sc-sm-backdrop hidden></div>
      <div class="sc-start-menu" data-sc-start-menu role="region" aria-label="Start menu" hidden>
        <div class="sc-sm-col sc-sm-ws">
          <div class="sc-sm-head"><span>Workspaces</span><span class="mono" data-sc-ws-count></span></div>
          <div class="sc-sm-list" data-sc-ws-list></div>
          <div class="sc-sm-filter">
            <span class="sc-search-glyph mono" aria-hidden="true">⌕</span>
            <input type="text" data-sc-ws-filter placeholder="Filter workspaces…" aria-label="Filter workspaces" spellcheck="false" autocomplete="off">
          </div>
        </div>
        <div class="sc-sm-col sc-sm-sk">
          <div class="sc-sm-head"><span>Skills</span><span class="mono" data-sc-sk-count></span></div>
          <div class="sc-sm-list" data-sc-sk-list></div>
          <div class="sc-sm-foot"><span class="mono sc-muted" data-sc-ws-domain></span></div>
        </div>
        <div class="sc-sm-col sc-sm-tk">
          <div class="sc-sm-head">
            <span data-sc-tk-title></span>
            <button type="button" class="sc-head-link" data-sc-open-pw>Promptware</button>
          </div>
          <div class="sc-sm-list" data-sc-tk-list></div>
          <button type="button" class="sc-sm-new" data-sc-new-task>+ Open task</button>
        </div>
      </div>
    </div>
    <div class="sc-bar" role="tablist" aria-label="Studio task bar" data-sc-bar></div>`

  const urlEl = root.querySelector("[data-sc-url]")
  const wpEl = root.querySelector("[data-sc-wallpaper]")
  const taskEl = root.querySelector("[data-sc-task]")
  const modalEl = root.querySelector("[data-sc-modal]")
  const smBackdropEl = root.querySelector("[data-sc-sm-backdrop]")
  const smEl = root.querySelector("[data-sc-start-menu]")
  const wsCountEl = root.querySelector("[data-sc-ws-count]")
  const wsListEl = root.querySelector("[data-sc-ws-list]")
  const wsFilterEl = root.querySelector("[data-sc-ws-filter]")
  const wsDomainEl = root.querySelector("[data-sc-ws-domain]")
  const skCountEl = root.querySelector("[data-sc-sk-count]")
  const skListEl = root.querySelector("[data-sc-sk-list]")
  const tkTitleEl = root.querySelector("[data-sc-tk-title]")
  const tkListEl = root.querySelector("[data-sc-tk-list]")
  const openPwBtn = root.querySelector("[data-sc-open-pw]")
  const newTaskBtn = root.querySelector("[data-sc-new-task]")
  const barEl = root.querySelector("[data-sc-bar]")

  function getWs(id = state.activeWorkspaceId) {
    return WORKSPACES.find((w) => w.id === id) || WORKSPACES[0]
  }

  function getTask(taskId) {
    return tasks.find((t) => t.taskId === taskId) || null
  }

  function focusTask(taskId) {
    const t = getTask(taskId)
    if (!t) return
    t.open = true
    state.activeWorkspaceId = t.workspaceId
    state.selectedSkillId = t.skillId
    state.activeTaskId = t.taskId
    state.modal = null
    state.menuOpen = false
    state.collapsedGroups.delete(t.workspaceId)
    render()
  }

  function openSkill(skillId) {
    const target = tasks.find((t) => t.skillId === skillId)
    if (target) {
      focusTask(target.taskId)
    }
  }

  function renderWallpaper() {
    const ws = getWs()
    const { audit } = ws
    const { line, area } = buildPulseSvgPath(audit.curve, 160, 48)
    const cellsHtml = audit.cells.map((c) => `<span class="sc-cell ${c}"></span>`).join("")

    wpEl.innerHTML = `
      <button type="button" class="sc-wp-audit" data-wp-audit aria-label="Open ${esc(ws.name)} audit">
        <div class="sc-wp-top">
          <div>
            <span class="sc-wp-pct mono">${audit.cleanPct}<span>%</span></span>
            <span class="sc-wp-verdict"><span class="sc-ok-dot"></span>${esc(audit.verdict)}</span>
          </div>
          <span class="sc-wp-ops mono">↑ ${audit.trend} · ${audit.ops} ops</span>
        </div>
        <div class="sc-wp-line" aria-hidden="true">
          <svg viewBox="0 0 160 48" preserveAspectRatio="none">
            <defs>
              <linearGradient id="sc-wpfill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#F4F4F5" stop-opacity="0.11"/>
                <stop offset="100%" stop-color="#F4F4F5" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <path d="${area}" fill="url(#sc-wpfill)"/>
            <path d="${line}" fill="none" stroke="rgba(244,244,245,0.75)" stroke-width="1.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
          </svg>
        </div>
        <div class="sc-strip">${cellsHtml}</div>
        <div class="sc-wp-foot mono">
          <span>p95 ${audit.p95Ms} ms · ${audit.diffSavings}% diff savings</span>
          <span>${esc(ws.name)} ›</span>
        </div>
      </button>`

    wpEl.querySelector("[data-wp-audit]")?.addEventListener("click", () => {
      state.menuOpen = false
      state.modal = { view: "audit" }
      render()
    })
  }

  function renderActiveTask() {
    const task = state.activeTaskId ? getTask(state.activeTaskId) : null
    if (!task) {
      taskEl.hidden = true
      taskEl.innerHTML = ""

      return
    }
    taskEl.hidden = false
    if (task.viewKind === "code") {
      renderCodeView(taskEl, task, {
        esc,
        onMutate(diffLine) {
          task.gen += 1
          task.lastDiff = diffLine
          render()
        },
      })
    } else if (task.viewKind === "finance") {
      renderFinanceView(taskEl, task, {
        esc,
        onMutate(diffLine) {
          task.gen += 1
          task.lastDiff = diffLine
          render()
        },
      })
    } else {
      renderTeaserView(taskEl, task, { onJumpDemo: openSkill })
    }
  }

  function renderModal() {
    if (!state.modal) {
      modalEl.hidden = true
      modalEl.innerHTML = ""

      return
    }
    modalEl.hidden = false
    const ws = getWs()
    const skill = state.modal.skillId ? ws.skills.find((s) => s.id === state.modal.skillId) || null : null
    renderStudioModal(modalEl, {
      workspace: ws,
      workspaces: WORKSPACES,
      view: state.modal.view,
      skill,
      esc,
      onClose() {
        state.modal = null
        render()
      },
      onSelectWorkspace(wsId) {
        state.activeWorkspaceId = wsId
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

    const ws = getWs()
    const q = state.filterQuery.trim().toLowerCase()
    const filteredWs = WORKSPACES.filter(
      (w) => !q || w.name.toLowerCase().includes(q) || w.domain.toLowerCase().includes(q) || w.branch.toLowerCase().includes(q),
    )

    wsCountEl.textContent = q ? `${filteredWs.length}/${WORKSPACES.length}` : String(WORKSPACES.length)
    wsDomainEl.textContent = `${ws.domain} · ${ws.branch}`

    wsListEl.innerHTML = filteredWs
      .map((w) => {
        const openCount = tasks.filter((t) => t.workspaceId === w.id && t.open).length
        const active = w.id === ws.id

        return `
        <div class="sc-sm-row-wrap${active ? " active" : ""}">
          <button type="button" class="sc-sm-row" data-ws="${esc(w.id)}">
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

    wsListEl.querySelectorAll("[data-ws]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeWorkspaceId = btn.dataset.ws
        const nextWs = getWs()
        const firstUi = nextWs.skills.find((s) => s.ui) || nextWs.skills[0]
        state.selectedSkillId = firstUi.id
        render()
      })
    })
    wsListEl.querySelectorAll("[data-ws-act]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation()
        const [view, wsId] = btn.dataset.wsAct.split(":")
        state.activeWorkspaceId = wsId
        state.menuOpen = false
        state.modal = { view }
        render()
      })
    })

    const activeSkill =
      ws.skills.find((s) => s.id === state.selectedSkillId && s.ui) ||
      ws.skills.find((s) => s.ui) ||
      ws.skills[0]
    state.selectedSkillId = activeSkill.id
    skCountEl.textContent = String(ws.skills.length)

    skListEl.innerHTML = ws.skills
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
        const sk = ws.skills.find((s) => s.id === btn.dataset.sk)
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
    newTaskBtn.textContent = `+ Open ${activeSkill.title}`
    const openCount = tasks.filter((t) => t.workspaceId === ws.id && t.skillId === activeSkill.id && t.open).length
    tkListEl.innerHTML = `<div class="sc-sm-empty">${
      openCount > 0 ? `${openCount} tab open in the task bar` : `${activeSkill.summary}`
    }</div>`
  }

  function renderTaskBar() {
    // Order: live demonstrable workspaces (acme-api, ledger) first, then the imagination workspaces collapsed
    const orderedWorkspaces = [
      WORKSPACES.find((w) => w.id === "acme-api"),
      WORKSPACES.find((w) => w.id === "ledger"),
      WORKSPACES.find((w) => w.id === "studio-kit"),
      WORKSPACES.find((w) => w.id === "growth-desk"),
      WORKSPACES.find((w) => w.id === "cutroom"),
    ].filter(Boolean)

    const groupsHtml = orderedWorkspaces
      .map((ws) => {
        const openTasks = tasks.filter((t) => t.workspaceId === ws.id && t.open)
        if (openTasks.length === 0) return ""
        const collapsed = state.collapsedGroups.has(ws.id)
        const hasActive = openTasks.some((t) => t.taskId === state.activeTaskId)
        const tabsHtml = collapsed
          ? ""
          : openTasks
              .map(
                (t) => `
                <button type="button" class="sc-bar-tab${t.taskId === state.activeTaskId ? " active" : ""}" data-bar-tab="${esc(t.taskId)}" title="${esc(ws.name)} · ${esc(t.title)} (${esc(t.taskId)})">
                  ${identiconSvg(t.taskId, 18)}
                  <span>${esc(t.title)}</span>
                </button>`,
              )
              .join("")

        return `
          <div class="sc-bar-group">
            <button type="button" class="sc-bar-ws${collapsed && hasActive ? " active" : ""}" data-bar-ws="${esc(ws.id)}" title="${esc(ws.name)} (${esc(ws.domain)}) · click to ${collapsed ? "expand" : "collapse"}">
              <span class="sc-ws-sq lg mono ${ws.tone}">${esc(ws.badge)}</span>
              ${collapsed ? `<span class="sc-bar-cnt mono">${openTasks.length}</span>` : ""}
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

    barEl.querySelectorAll("[data-bar-ws]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const wsId = btn.dataset.barWs
        const collapsing = !state.collapsedGroups.has(wsId)
        if (collapsing) {
          state.collapsedGroups.add(wsId)
          const active = state.activeTaskId ? getTask(state.activeTaskId) : null
          if (active && active.workspaceId === wsId) {
            state.activeTaskId = null
          }
        } else {
          state.collapsedGroups.delete(wsId)
          state.activeWorkspaceId = wsId
        }
        render()
      })
    })

    barEl.querySelectorAll("[data-bar-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.barTab
        state.menuOpen = false
        state.modal = null
        if (state.activeTaskId === id) {
          state.activeTaskId = null
          render()

          return
        }
        focusTask(id)
      })
    })

    barEl.querySelector("[data-bar-empty]")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) {
        state.menuOpen = false
        state.modal = null
        state.activeTaskId = null
        render()
      }
    })
  }

  function renderUrl() {
    const nextUrl = state.modal
      ? `localhost:7777/${state.modal.view === "promptware" && state.modal.skillId ? `skills/${state.modal.skillId}` : state.modal.view}`
      : state.activeTaskId
        ? `localhost:7777/tasks/${state.activeTaskId}`
        : "localhost:7777/"
    if (urlEl) {
      urlEl.textContent = nextUrl
    }
    if (onUrlChange) {
      onUrlChange(nextUrl)
    }
  }

  function render() {
    renderUrl()
    renderWallpaper()
    renderActiveTask()
    renderModal()
    renderStartMenu()
    renderTaskBar()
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

  newTaskBtn.addEventListener("click", () => {
    const ws = getWs()
    const target =
      tasks.find((t) => t.workspaceId === ws.id && t.skillId === state.selectedSkillId) ||
      tasks.find((t) => t.workspaceId === ws.id)
    if (target) {
      focusTask(target.taskId)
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
      const t = getTask("t-pr77b9")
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
      focusTask("t-pr77b9")
    },
    openBudget() {
      focusTask("t-fn50d1")
    },
    openAudit(wsId = "acme-api") {
      state.activeWorkspaceId = wsId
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
      state.activeTaskId = null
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
