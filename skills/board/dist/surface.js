var __chunkGraphs;
var __chunkSeen;
var __chunkNonce;
var __preload = (id, seenOnly) => {
  for (var [base, graph, ids] of __chunkGraphs || [])
    for (var stack = [id], g = globalThis, d = g.document, head, j, node, k, link;j = stack.pop(); )
      if (!__chunkSeen[j] && (node = graph[j])) {
        __chunkSeen[j] = 1;
        for (k = 1;k < node.length; k++)
          stack.push(ids[node[k]]);
        if (!seenOnly && j !== id && (head = d && d.head)) {
          if (__chunkNonce === undefined)
            __chunkNonce = (k = d.querySelector("meta[property=csp-nonce]")) && (k.nonce || k.getAttribute("nonce")) || "";
          link = d.createElement("link");
          link.rel = "modulepreload";
          link.crossOrigin = "";
          if (__chunkNonce)
            link.nonce = __chunkNonce;
          link.href = new g.URL(node[0], base);
          head.appendChild(link);
        }
      }
};
var __chunks = (base, ids, nodes, entry) => {
  for (var graph = {}, i = 0;i < ids.length; i++)
    graph[ids[i]] = nodes[i];
  (__chunkGraphs ||= []).push([base, graph, ids]);
  __chunkSeen ||= {};
  __preload(ids[entry], 1);
};
__chunks(import.meta.url,["vzt0gemh","pchk1vz2"],[["./surface.js"],["./chunk-index-pchk1vz2.js"]],0);

// skills/board/surface.ts
var VALID_COLUMNS = new Set(["todo", "doing", "done"]);
var VALID_FILTERS = new Set(["all", "todo", "doing", "done"]);
function defaultState() {
  return { nextId: 1, filter: "all", cards: [] };
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function columnDefaultX(col) {
  if (col === "todo") {
    return 40;
  }
  if (col === "doing") {
    return 320;
  }
  return 600;
}
function createBoardSurface() {
  let state = defaultState();
  function buildHandles() {
    const handles = [
      {
        name: "add_card",
        description: "Add a card to the board",
        params: {
          title: { type: "string", required: true, description: "Card title" },
          column: { type: "todo|doing|done", required: false, description: "Column (default: todo)" },
          x: { type: "number", required: false },
          y: { type: "number", required: false }
        }
      },
      {
        name: "focus_column",
        description: "Quietly filter visible column (all|todo|doing|done)",
        params: {
          column: { type: "all|todo|doing|done", required: true }
        }
      }
    ];
    if (state.cards.length > 0) {
      handles.push({
        name: "move_card",
        description: "Move a card to another column or coordinates",
        params: {
          id: { type: "number", required: true },
          column: { type: "todo|doing|done", required: false },
          x: { type: "number", required: false },
          y: { type: "number", required: false }
        }
      }, {
        name: "delete_card",
        description: "Delete a card by id",
        params: {
          id: { type: "number", required: true }
        }
      });
    }
    return handles;
  }
  return {
    view(route) {
      const normalized = route.startsWith("/") ? route : `/${route}`;
      const visible = state.filter === "all" ? state.cards : state.cards.filter((c) => c.column === state.filter);
      const counts = {
        todo: state.cards.filter((c) => c.column === "todo").length,
        doing: state.cards.filter((c) => c.column === "doing").length,
        done: state.cards.filter((c) => c.column === "done").length
      };
      return {
        route: normalized === "/" ? "/" : normalized,
        title: `Board (${state.cards.length} cards)`,
        facts: {
          filter: state.filter,
          counts,
          cards: visible.map((c) => ({ id: c.id, title: c.title, column: c.column, x: c.x, y: c.y }))
        },
        handles: buildHandles()
      };
    },
    act(handle, payload) {
      const data = isRecord(payload) ? payload : {};
      if (handle === "add_card") {
        const title = typeof data.title === "string" ? data.title.trim() : "";
        if (title.length === 0) {
          return { ok: false, status: 422, reason: "title must be a non-empty string" };
        }
        const rawCol = typeof data.column === "string" ? data.column : "todo";
        if (!VALID_COLUMNS.has(rawCol)) {
          return { ok: false, status: 422, reason: `invalid column "${rawCol}" (expected todo|doing|done)` };
        }
        const column = rawCol;
        const colIndex = state.cards.filter((c) => c.column === column).length;
        const card = {
          id: state.nextId,
          title,
          column,
          x: typeof data.x === "number" ? data.x : columnDefaultX(column),
          y: typeof data.y === "number" ? data.y : 72 + colIndex * 88
        };
        state.nextId += 1;
        state.cards.push(card);
        return { ok: true, route: "/", summary: `added card #${card.id} in ${column}` };
      }
      if (handle === "move_card") {
        if (state.cards.length === 0) {
          return { ok: false, status: 422, reason: "no cards on board" };
        }
        const id = typeof data.id === "number" ? data.id : Number(data.id);
        const card = state.cards.find((c) => c.id === id);
        if (!card) {
          return { ok: false, status: 422, reason: `card #${String(data.id)} not found` };
        }
        if (data.column !== undefined) {
          if (typeof data.column !== "string" || !VALID_COLUMNS.has(data.column)) {
            return { ok: false, status: 422, reason: `invalid column "${String(data.column)}"` };
          }
          card.column = data.column;
          if (typeof data.x !== "number") {
            card.x = columnDefaultX(card.column);
          }
        }
        if (typeof data.x === "number") {
          card.x = Math.round(data.x);
        }
        if (typeof data.y === "number") {
          card.y = Math.round(data.y);
        }
        return { ok: true, route: "/", summary: `moved card #${card.id} to ${card.column}` };
      }
      if (handle === "delete_card") {
        if (state.cards.length === 0) {
          return { ok: false, status: 422, reason: "no cards on board" };
        }
        const id = typeof data.id === "number" ? data.id : Number(data.id);
        const idx = state.cards.findIndex((c) => c.id === id);
        if (idx === -1) {
          return { ok: false, status: 422, reason: `card #${String(data.id)} not found` };
        }
        state.cards.splice(idx, 1);
        return { ok: true, route: "/", summary: `deleted card #${id}` };
      }
      if (handle === "focus_column") {
        const col = typeof data.column === "string" ? data.column : "";
        if (!VALID_FILTERS.has(col)) {
          return { ok: false, status: 422, reason: `invalid filter "${col}" (expected all|todo|doing|done)` };
        }
        state.filter = col;
        return { ok: true, quiet: true, route: "/", summary: `focused ${col}` };
      }
      return { ok: false, status: 422, reason: `unknown handle "${handle}"` };
    },
    dump() {
      return JSON.parse(JSON.stringify(state));
    },
    load(snapshot) {
      if (!isRecord(snapshot)) {
        state = defaultState();
        return;
      }
      const nextId = typeof snapshot.nextId === "number" ? snapshot.nextId : 1;
      const filter = typeof snapshot.filter === "string" && VALID_FILTERS.has(snapshot.filter) ? snapshot.filter : "all";
      const rawCards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
      const cards = [];
      for (const item of rawCards) {
        if (isRecord(item) && typeof item.id === "number" && typeof item.title === "string" && typeof item.column === "string" && VALID_COLUMNS.has(item.column)) {
          cards.push({
            id: item.id,
            title: item.title,
            column: item.column,
            x: typeof item.x === "number" ? item.x : columnDefaultX(item.column),
            y: typeof item.y === "number" ? item.y : 72
          });
        }
      }
      state = { nextId, filter, cards };
    }
  };
}
if (typeof window !== "undefined") {
  window.__surface = createBoardSurface();
  if (!window.__SURFACE_HEADLESS) {
    (__preload("pchk1vz2"), import("./chunk-index-pchk1vz2.js")).then(({ mountBoardUi }) => {
      mountBoardUi();
    });
  }
}
export {
  createBoardSurface
};
