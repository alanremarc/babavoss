// Phase 2 vanilla HTML5 Canvas UI for board skill obeying UI-follows-View (zero framework lock-in)

import type { ViewSnapshot } from "../../../src/contracts/index.ts"
import { createFollowerBridge } from "../../../src/client/index.ts"

interface CardFact {
  readonly id: number
  readonly title: string
  readonly column: "todo" | "doing" | "done"
  readonly x: number
  readonly y: number
}

const COLUMNS: readonly ("todo" | "doing" | "done")[] = ["todo", "doing", "done"]
const CARD_W = 220
const CARD_H = 66

function columnFromX(x: number): "todo" | "doing" | "done" {
  if (x < 300) {
    return "todo"
  }
  if (x < 580) {
    return "doing"
  }

  return "done"
}

export function mountBoardUi(): void {
  const root = document.getElementById("app")

  if (!root) {
    return
  }

  const bridge = createFollowerBridge()

  root.innerHTML = `
    <div class="shell">
      <div class="toolbar">
        <div>
          <h1 class="title" id="board-title">Board</h1>
          <div class="meta" id="board-meta">connecting...</div>
        </div>
        <div class="controls">
          <input id="card-title" type="text" placeholder="New card title..." />
          <select id="card-col">
            <option value="todo">todo</option>
            <option value="doing">doing</option>
            <option value="done">done</option>
          </select>
          <button class="primary" id="btn-add" type="button">Add Card</button>
          <select id="col-filter" aria-label="Filter column">
            <option value="all">all</option>
            <option value="todo">todo</option>
            <option value="doing">doing</option>
            <option value="done">done</option>
          </select>
          <button id="btn-steal" type="button" style="display:none">Take Control</button>
        </div>
      </div>
      <div class="canvas-wrap">
        <canvas id="board-canvas" width="880" height="460"></canvas>
      </div>
      <div class="status" id="board-status"></div>
    </div>
  `

  const titleEl = document.getElementById("board-title")!
  const metaEl = document.getElementById("board-meta")!
  const statusEl = document.getElementById("board-status")!
  const inputEl = document.getElementById("card-title") as HTMLInputElement
  const colEl = document.getElementById("card-col") as HTMLSelectElement
  const addBtn = document.getElementById("btn-add") as HTMLButtonElement
  const filterEl = document.getElementById("col-filter") as HTMLSelectElement
  const stealBtn = document.getElementById("btn-steal") as HTMLButtonElement
  const canvas = document.getElementById("board-canvas") as HTMLCanvasElement
  const ctx = canvas.getContext("2d")!

  let latestView: ViewSnapshot | null = null
  let latestGen = 0
  let dragging: { id: number; offsetX: number; offsetY: number; x: number; y: number } | null = null

  function offeredHandles(): Set<string> {
    return new Set((latestView?.handles ?? []).map((h) => h.name))
  }

  function currentCards(): CardFact[] {
    const raw = latestView?.facts.cards

    return Array.isArray(raw) ? (raw as CardFact[]) : []
  }

  function draw(): void {
    const view = latestView
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    // Column lanes
    COLUMNS.forEach((col, i) => {
      const laneX = 20 + i * 280
      ctx.fillStyle = "#161c27"
      ctx.fillRect(laneX, 16, 260, canvas.height - 32)
      ctx.strokeStyle = "#263042"
      ctx.strokeRect(laneX, 16, 260, canvas.height - 32)
      ctx.fillStyle = "#9ea8b8"
      ctx.font = "600 13px ui-sans-serif, system-ui, sans-serif"
      ctx.fillText(col.toUpperCase(), laneX + 14, 42)
    })

    if (!view) {
      return
    }

    titleEl.textContent = view.title
    metaEl.textContent = `role: ${bridge.getRole()} · gen: ${latestGen}`
    stealBtn.style.display = bridge.getRole() === "follower" ? "inline-block" : "none"

    const offered = offeredHandles()
    addBtn.disabled = !offered.has("add_card")
    filterEl.disabled = !offered.has("focus_column")
    if (typeof view.facts.filter === "string") {
      filterEl.value = view.facts.filter
    }

    for (const card of currentCards()) {
      const x = dragging && dragging.id === card.id ? dragging.x : card.x
      const y = dragging && dragging.id === card.id ? dragging.y : card.y

      ctx.fillStyle = "#1f293a"
      ctx.strokeStyle = dragging && dragging.id === card.id ? "#3b82f6" : "#374660"
      ctx.lineWidth = 1.5
      ctx.fillRect(x, y, CARD_W, CARD_H)
      ctx.strokeRect(x, y, CARD_W, CARD_H)

      ctx.fillStyle = "#e6edf3"
      ctx.font = "500 13px ui-sans-serif, system-ui, sans-serif"
      ctx.fillText(`#${card.id} ${card.title}`, x + 12, y + 28, CARD_W - 24)
      ctx.fillStyle = "#8b949e"
      ctx.font = "11px ui-monospace, monospace"
      ctx.fillText(card.column, x + 12, y + 48)
    }
  }

  function applyUpdate(gen: number, view: ViewSnapshot): void {
    latestGen = gen
    latestView = view
    draw()
  }

  bridge.onView((ev) => applyUpdate(ev.gen, ev.view))
  bridge.onRole(() => draw())

  // Gesture-only writes: explicit click / change / drag-drop
  addBtn.addEventListener("click", async () => {
    statusEl.textContent = ""
    const res = await bridge.dispatch("add_card", {
      title: inputEl.value,
      column: colEl.value,
    })

    if (!res.result.ok) {
      statusEl.textContent = res.result.reason
    } else {
      inputEl.value = ""
    }
  })

  filterEl.addEventListener("change", async () => {
    statusEl.textContent = ""
    const res = await bridge.dispatch("focus_column", { column: filterEl.value })

    if (!res.result.ok) {
      statusEl.textContent = res.result.reason
    }
  })

  stealBtn.addEventListener("click", () => {
    bridge.stealLease()
  })

  function canvasPoint(ev: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height

    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY,
    }
  }

  canvas.addEventListener("pointerdown", (ev) => {
    if (!offeredHandles().has("move_card")) {
      return
    }
    const pt = canvasPoint(ev)
    const hit = [...currentCards()].reverse().find(
      (c) => pt.x >= c.x && pt.x <= c.x + CARD_W && pt.y >= c.y && pt.y <= c.y + CARD_H,
    )

    if (hit) {
      dragging = { id: hit.id, offsetX: pt.x - hit.x, offsetY: pt.y - hit.y, x: hit.x, y: hit.y }
      draw()
    }
  })

  canvas.addEventListener("pointermove", (ev) => {
    if (!dragging) {
      return
    }
    const pt = canvasPoint(ev)
    dragging.x = pt.x - dragging.offsetX
    dragging.y = pt.y - dragging.offsetY
    draw()
  })

  canvas.addEventListener("pointerup", async () => {
    if (!dragging) {
      return
    }
    const dropped = dragging
    dragging = null
    statusEl.textContent = ""
    const res = await bridge.dispatch("move_card", {
      id: dropped.id,
      column: columnFromX(dropped.x + CARD_W / 2),
      x: Math.round(dropped.x),
      y: Math.round(dropped.y),
    })

    if (!res.result.ok) {
      statusEl.textContent = res.result.reason
    }
    draw()
  })

  // Read-only initial fetch (zero writes on mount)
  void bridge.refresh("/").then((res) => {
    applyUpdate(res.gen, res.view)
  })
}
