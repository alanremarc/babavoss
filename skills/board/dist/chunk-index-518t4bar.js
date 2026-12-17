// src/contracts/errors.ts
var ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  E_STALE_GEN: "E_STALE_GEN",
  E_REFUSED: "E_REFUSED",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_LEASE_LOST: "E_LEASE_LOST",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_RUNTIME_FAILED: "E_RUNTIME_FAILED",
  E_MANIFEST_INVALID: "E_MANIFEST_INVALID",
  E_HASH_MISMATCH: "E_HASH_MISMATCH",
  E_INTERNAL: "E_INTERNAL"
};
// src/client/index.ts
function getScope() {
  return typeof window !== "undefined" ? window : globalThis;
}
function isHeadless() {
  return Boolean(getScope().__SURFACE_HEADLESS);
}
function registerSurface(surface) {
  const scope = getScope();
  scope.__surface = surface;
  return surface;
}
function makeHostError(shape) {
  const resolved = shape ?? {
    code: ERROR_CODES.E_INTERNAL,
    message: "host capability call failed"
  };
  const err = new Error(resolved.message);
  err.shape = resolved;
  return err;
}
function connectSurface(options = {}) {
  const scope = getScope();
  if (options.surface) {
    registerSurface(options.surface);
  }
  if (!options.url && scope.__surfaceBridge && scope.__surfaceHost) {
    const injected = scope.__surfaceBridge;
    const host = scope.__surfaceHost;
    return {
      get role() {
        return injected.role;
      },
      get gen() {
        return injected.gen;
      },
      host,
      view: (route = "/") => injected.view(route),
      act: (handle, payload, route = "/") => injected.act(handle, payload, route),
      subscribe: (listener) => injected.subscribe(listener),
      onRoleChange: (listener) => injected.onRoleChange(listener),
      stealLease: () => injected.stealLease()
    };
  }
  const rpcUrl = options.url ?? scope.__SURFACE_RPC_URL;
  if (!rpcUrl) {
    throw new Error("No Surface RPC URL provided and window.__SURFACE_RPC_URL is unset");
  }
  const ws = new WebSocket(rpcUrl);
  let seq = 0;
  let role = "follower";
  let currentGen = 0;
  let readySent = false;
  let resolveOpen = () => {};
  const openPromise = new Promise((resolve) => {
    resolveOpen = resolve;
  });
  const pendingSyscalls = new Map;
  const pendingPerson = new Map;
  const watchHandlers = new Map;
  const viewListeners = new Set;
  const roleListeners = new Set;
  function nextId(prefix) {
    seq += 1;
    return `${prefix}-${seq}`;
  }
  function send(msg) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }
  function emitRole(nextRole, gen) {
    role = nextRole;
    currentGen = gen;
    for (const listener of roleListeners) {
      listener({ role, gen: currentGen });
    }
  }
  function emitView(gen, view) {
    currentGen = gen;
    for (const listener of viewListeners) {
      listener({ gen, view });
    }
  }
  async function callSyscall(method, params) {
    await openPromise;
    return new Promise((resolve, reject) => {
      const id = nextId("sys");
      pendingSyscalls.set(id, { resolve: (v) => resolve(v), reject });
      send({ type: "syscall", id, method, params });
    });
  }
  const host = {
    fs: {
      read: (params) => callSyscall("host.fs.read", params),
      write: (params) => callSyscall("host.fs.write", params),
      watch: async (params, onEvent) => {
        const res = await callSyscall("host.fs.watch", params);
        if (onEvent) {
          watchHandlers.set(res.watchId, onEvent);
        }
        return {
          watchId: res.watchId,
          close: async () => {
            watchHandlers.delete(res.watchId);
          }
        };
      }
    },
    exec: (params) => callSyscall("host.exec", params),
    net: (params) => callSyscall("host.net", params)
  };
  scope.__surfaceHost = host;
  function maybeReady() {
    if (readySent || ws.readyState !== 1) {
      return;
    }
    if (options.surface ?? scope.__surface) {
      readySent = true;
      send({ type: "ready" });
    }
  }
  ws.addEventListener("open", () => {
    const clientRole = options.role ?? (isHeadless() ? "headless" : "browser");
    send({ type: "hello", role: clientRole, ...options.steal ? { steal: true } : {} });
    resolveOpen();
    maybeReady();
  });
  ws.addEventListener("message", async (ev) => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : String(ev.data));
    } catch {
      return;
    }
    if (msg.type === "lease_assigned") {
      emitRole(msg.role, msg.gen);
      const surface = options.surface ?? scope.__surface;
      if (msg.role === "leader" && surface) {
        if (msg.hasSnapshot) {
          await surface.load(msg.snapshot);
        }
        maybeReady();
      }
      return;
    }
    if (msg.type === "reload") {
      if (typeof location !== "undefined" && typeof location.reload === "function") {
        location.reload();
      }
      return;
    }
    if (msg.type === "lease_demoted") {
      emitRole("follower", currentGen);
      return;
    }
    if (msg.type === "lease_promoted") {
      emitRole("leader", msg.gen);
      const surface = options.surface ?? scope.__surface;
      if (surface && msg.hasSnapshot) {
        await surface.load(msg.snapshot);
      }
      return;
    }
    if (msg.type === "syscall_result") {
      const pending = pendingSyscalls.get(msg.id);
      if (!pending) {
        return;
      }
      pendingSyscalls.delete(msg.id);
      if (msg.ok) {
        pending.resolve(msg.result);
      } else {
        pending.reject(makeHostError(msg.error));
      }
      return;
    }
    if (msg.type === "person_act_result") {
      const pending = pendingPerson.get(msg.id);
      if (pending) {
        pendingPerson.delete(msg.id);
        pending.resolve({ gen: msg.gen, result: msg.result, ...msg.view ? { view: msg.view } : {} });
      }
      if (msg.view) {
        emitView(msg.gen, msg.view);
      }
      return;
    }
    if (msg.type === "person_view_result") {
      const pending = pendingPerson.get(msg.id);
      if (pending) {
        pendingPerson.delete(msg.id);
        pending.resolve({ gen: msg.gen, view: msg.view });
      }
      emitView(msg.gen, msg.view);
      return;
    }
    if (msg.type === "view_push") {
      emitView(msg.gen, msg.view);
      return;
    }
    if (msg.type === "fs_watch_event") {
      watchHandlers.get(msg.event.watchId)?.(msg.event);
      return;
    }
    if (msg.type === "vm_view" || msg.type === "vm_act" || msg.type === "vm_dump" || msg.type === "vm_load") {
      const surface = options.surface ?? scope.__surface;
      if (!surface) {
        send({
          type: "reply",
          id: msg.id,
          ok: false,
          error: { code: ERROR_CODES.E_RUNTIME_FAILED, message: "window.__surface not registered" }
        });
        return;
      }
      try {
        let result;
        if (msg.type === "vm_view") {
          result = await surface.view(msg.route);
        } else if (msg.type === "vm_act") {
          result = await surface.act(msg.handle, msg.payload);
        } else if (msg.type === "vm_dump") {
          result = await surface.dump();
        } else {
          await surface.load(msg.snapshot);
          result = { ok: true };
        }
        send({ type: "reply", id: msg.id, ok: true, result });
      } catch (err) {
        const shape = err?.shape ?? {
          code: ERROR_CODES.E_RUNTIME_FAILED,
          message: err instanceof Error ? err.message : String(err)
        };
        send({ type: "reply", id: msg.id, ok: false, error: shape });
      }
    }
  });
  return {
    get role() {
      return role;
    },
    get gen() {
      return currentGen;
    },
    host,
    async view(route = "/") {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("pv");
        pendingPerson.set(id, { resolve: (v) => resolve(v), reject });
        send({ type: "person_view", id, route });
      });
    },
    async act(handle, payload, route = "/") {
      await openPromise;
      return new Promise((resolve, reject) => {
        const id = nextId("pa");
        pendingPerson.set(id, { resolve: (v) => resolve(v), reject });
        send({ type: "person_act", id, handle, payload, route });
      });
    },
    subscribe(listener) {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },
    onRoleChange(listener) {
      roleListeners.add(listener);
      return () => roleListeners.delete(listener);
    },
    stealLease() {
      send({ type: "hello", role: "browser", steal: true });
    },
    close() {
      ws.close();
    }
  };
}
function createFollowerBridge(client = connectSurface()) {
  return {
    getRole: () => client.role,
    getGen: () => client.gen,
    refresh: (route = "/") => client.view(route),
    dispatch: (handle, payload, route = "/") => client.act(handle, payload, route),
    onView: (listener) => client.subscribe(listener),
    onRole: (listener) => client.onRoleChange(listener),
    stealLease: () => client.stealLease()
  };
}

// skills/board/ui/index.ts
var COLUMNS = ["todo", "doing", "done"];
var CARD_W = 220;
var CARD_H = 66;
function columnFromX(x) {
  if (x < 300) {
    return "todo";
  }
  if (x < 580) {
    return "doing";
  }
  return "done";
}
function mountBoardUi() {
  const root = document.getElementById("app");
  if (!root) {
    return;
  }
  const bridge = createFollowerBridge();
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
  `;
  const titleEl = document.getElementById("board-title");
  const metaEl = document.getElementById("board-meta");
  const statusEl = document.getElementById("board-status");
  const inputEl = document.getElementById("card-title");
  const colEl = document.getElementById("card-col");
  const addBtn = document.getElementById("btn-add");
  const filterEl = document.getElementById("col-filter");
  const stealBtn = document.getElementById("btn-steal");
  const canvas = document.getElementById("board-canvas");
  const ctx = canvas.getContext("2d");
  let latestView = null;
  let latestGen = 0;
  let dragging = null;
  function offeredHandles() {
    return new Set((latestView?.handles ?? []).map((h) => h.name));
  }
  function currentCards() {
    const raw = latestView?.facts.cards;
    return Array.isArray(raw) ? raw : [];
  }
  function draw() {
    const view = latestView;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    COLUMNS.forEach((col, i) => {
      const laneX = 20 + i * 280;
      ctx.fillStyle = "#161c27";
      ctx.fillRect(laneX, 16, 260, canvas.height - 32);
      ctx.strokeStyle = "#263042";
      ctx.strokeRect(laneX, 16, 260, canvas.height - 32);
      ctx.fillStyle = "#9ea8b8";
      ctx.font = "600 13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(col.toUpperCase(), laneX + 14, 42);
    });
    if (!view) {
      return;
    }
    titleEl.textContent = view.title;
    metaEl.textContent = `role: ${bridge.getRole()} · gen: ${latestGen}`;
    stealBtn.style.display = bridge.getRole() === "follower" ? "inline-block" : "none";
    const offered = offeredHandles();
    addBtn.disabled = !offered.has("add_card");
    filterEl.disabled = !offered.has("focus_column");
    if (typeof view.facts.filter === "string") {
      filterEl.value = view.facts.filter;
    }
    for (const card of currentCards()) {
      const x = dragging && dragging.id === card.id ? dragging.x : card.x;
      const y = dragging && dragging.id === card.id ? dragging.y : card.y;
      ctx.fillStyle = "#1f293a";
      ctx.strokeStyle = dragging && dragging.id === card.id ? "#3b82f6" : "#374660";
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, y, CARD_W, CARD_H);
      ctx.strokeRect(x, y, CARD_W, CARD_H);
      ctx.fillStyle = "#e6edf3";
      ctx.font = "500 13px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText(`#${card.id} ${card.title}`, x + 12, y + 28, CARD_W - 24);
      ctx.fillStyle = "#8b949e";
      ctx.font = "11px ui-monospace, monospace";
      ctx.fillText(card.column, x + 12, y + 48);
    }
  }
  function applyUpdate(gen, view) {
    latestGen = gen;
    latestView = view;
    draw();
  }
  bridge.onView((ev) => applyUpdate(ev.gen, ev.view));
  bridge.onRole(() => draw());
  addBtn.addEventListener("click", async () => {
    statusEl.textContent = "";
    const res = await bridge.dispatch("add_card", {
      title: inputEl.value,
      column: colEl.value
    });
    if (!res.result.ok) {
      statusEl.textContent = res.result.reason;
    } else {
      inputEl.value = "";
    }
  });
  filterEl.addEventListener("change", async () => {
    statusEl.textContent = "";
    const res = await bridge.dispatch("focus_column", { column: filterEl.value });
    if (!res.result.ok) {
      statusEl.textContent = res.result.reason;
    }
  });
  stealBtn.addEventListener("click", () => {
    bridge.stealLease();
  });
  function canvasPoint(ev) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY
    };
  }
  canvas.addEventListener("pointerdown", (ev) => {
    if (!offeredHandles().has("move_card")) {
      return;
    }
    const pt = canvasPoint(ev);
    const hit = [...currentCards()].reverse().find((c) => pt.x >= c.x && pt.x <= c.x + CARD_W && pt.y >= c.y && pt.y <= c.y + CARD_H);
    if (hit) {
      dragging = { id: hit.id, offsetX: pt.x - hit.x, offsetY: pt.y - hit.y, x: hit.x, y: hit.y };
      draw();
    }
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (!dragging) {
      return;
    }
    const pt = canvasPoint(ev);
    dragging.x = pt.x - dragging.offsetX;
    dragging.y = pt.y - dragging.offsetY;
    draw();
  });
  canvas.addEventListener("pointerup", async () => {
    if (!dragging) {
      return;
    }
    const dropped = dragging;
    dragging = null;
    statusEl.textContent = "";
    const res = await bridge.dispatch("move_card", {
      id: dropped.id,
      column: columnFromX(dropped.x + CARD_W / 2),
      x: Math.round(dropped.x),
      y: Math.round(dropped.y)
    });
    if (!res.result.ok) {
      statusEl.textContent = res.result.reason;
    }
    draw();
  });
  bridge.refresh("/").then((res) => {
    applyUpdate(res.gen, res.view);
  });
}
export {
  mountBoardUi
};
