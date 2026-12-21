// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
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
// sdk/core/calls.ts
var REFUSAL_CODES = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_CAPABILITY_DENIED];
function hostRefusal(err) {
  if (!(err instanceof Error) || !("shape" in err)) {
    return null;
  }
  const shape = err.shape;
  return shape && REFUSAL_CODES.includes(shape.code) ? shape.message : null;
}

// skills/imagine/spatial.ts
function boardKey(source, slug) {
  return `${source}/${slug}`;
}
function boardFilePath(source, slug) {
  return source === "tracked" ? `canvases/${slug}.canvas.json` : `.local/canvases/${slug}.canvas.json`;
}
function defaultWidgetSize(kind, body) {
  const lines = Math.max(1, body.split(/\r?\n/).length);
  if (kind === "metric") {
    return { w: 200, h: 108 };
  }
  if (kind === "table") {
    return { w: 300, h: Math.min(260, 96 + lines * 24) };
  }
  if (kind === "barlist") {
    return { w: 260, h: Math.min(240, 88 + lines * 24) };
  }
  return { w: 248, h: Math.min(240, 88 + lines * 20) };
}
function computeRelativePlacement(widgets, anchorId, side, w, h, gap = 56) {
  if (!anchorId || widgets.length === 0) {
    return { x: 80, y: 80 };
  }
  const anchor = widgets.find((n) => n.id === anchorId);
  if (!anchor) {
    const maxRight = Math.max(...widgets.map((n) => n.x + n.w));
    return { x: Math.round(maxRight + gap), y: 80 };
  }
  if (side === "right") {
    return { x: Math.round(anchor.x + anchor.w + gap), y: anchor.y };
  }
  if (side === "left") {
    return { x: Math.round(anchor.x - w - gap), y: anchor.y };
  }
  if (side === "above") {
    return { x: anchor.x, y: Math.round(anchor.y - h - gap) };
  }
  return { x: anchor.x, y: Math.round(anchor.y + anchor.h + gap) };
}
function rectsOverlap(a, b, pad = 12) {
  return a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
}
function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const ccw = (px, py, qx, qy, rx, ry) => (ry - py) * (qx - px) > (qy - py) * (rx - px);
  return ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) && ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy);
}
function auditBoardLayout(widgets, edges) {
  const overlaps = [];
  for (let i = 0;i < widgets.length; i += 1) {
    for (let j = i + 1;j < widgets.length; j += 1) {
      if (rectsOverlap(widgets[i], widgets[j])) {
        overlaps.push({ a: widgets[i].id, b: widgets[j].id });
      }
    }
  }
  const byId = new Map(widgets.map((w) => [w.id, w]));
  const crossings = [];
  for (let i = 0;i < edges.length; i += 1) {
    const e1 = edges[i];
    const a1 = byId.get(e1.from);
    const b1 = byId.get(e1.to);
    if (!a1 || !b1) {
      continue;
    }
    for (let j = i + 1;j < edges.length; j += 1) {
      const e2 = edges[j];
      if (e1.from === e2.from || e1.from === e2.to || e1.to === e2.from || e1.to === e2.to) {
        continue;
      }
      const a2 = byId.get(e2.from);
      const b2 = byId.get(e2.to);
      if (!a2 || !b2) {
        continue;
      }
      if (segmentsCross(a1.x + a1.w / 2, a1.y + a1.h / 2, b1.x + b1.w / 2, b1.y + b1.h / 2, a2.x + a2.w / 2, a2.y + a2.h / 2, b2.x + b2.w / 2, b2.y + b2.h / 2)) {
        crossings.push({ a: e1.id, b: e2.id });
      }
    }
  }
  const foregroundCount = widgets.filter((w) => w.salience === "foreground").length;
  return { overlaps, crossings, foregroundCount };
}
function resolveBoardOverlaps(widgets, gap = 28) {
  let moved = 0;
  for (let pass = 0;pass < 24; pass += 1) {
    let any = false;
    for (let i = 0;i < widgets.length; i += 1) {
      for (let j = i + 1;j < widgets.length; j += 1) {
        const a = widgets[i];
        const b = widgets[j];
        if (!rectsOverlap(a, b, gap)) {
          continue;
        }
        any = true;
        const dx = b.x + b.w / 2 - (a.x + a.w / 2);
        const dy = b.y + b.h / 2 - (a.y + a.h / 2);
        const overlapX = (a.w + b.w) / 2 + gap - Math.abs(dx);
        const overlapY = (a.h + b.h) / 2 + gap - Math.abs(dy);
        if (overlapX <= overlapY) {
          const shift = Math.ceil(overlapX);
          b.x = Math.round(b.x + (dx >= 0 ? shift : -shift));
        } else {
          const shift = Math.ceil(overlapY);
          b.y = Math.round(b.y + (dy >= 0 ? shift : -shift));
        }
        moved += 1;
      }
    }
    if (!any) {
      break;
    }
  }
  return moved;
}

// skills/imagine/surface.ts
var VALID_SOURCES = new Set(["tracked", "local"]);
var VALID_SIDES = new Set(["right", "left", "below", "above"]);
var VALID_SALIENCE = new Set(["foreground", "normal", "background"]);
var VALID_KINDS = new Set(["note", "metric", "stack", "table", "barlist"]);
var VALID_TONES = new Set(["neutral", "accent", "warn", "danger"]);
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function defaultState() {
  return { activeBoardKey: null, history: [], boards: {} };
}
function slugify(raw) {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
}
function createImagineSurface(host) {
  let state = defaultState();
  function getHost() {
    if (typeof host === "function") {
      return host();
    }
    if (host) {
      return host;
    }
    if (typeof window !== "undefined") {
      return window.__surfaceHost;
    }
    return;
  }
  function linksOf(targetKey) {
    const board = state.boards[targetKey];
    const outgoing = board ? [...new Set(board.widgets.filter((w) => w.link).map((w) => boardKey(w.link.source, w.link.slug)))] : [];
    const incoming = [];
    for (const [k, b] of Object.entries(state.boards)) {
      if (k !== targetKey && b.widgets.some((w) => w.link && boardKey(w.link.source, w.link.slug) === targetKey)) {
        incoming.push(k);
      }
    }
    return { outgoing, incoming };
  }
  function activeBoard() {
    return state.activeBoardKey ? state.boards[state.activeBoardKey] : undefined;
  }
  function buildHandles(active) {
    const handles = [
      {
        name: "create_board",
        description: "Create a new spatial board (source: tracked in canvases/ or local in .local/canvases/)",
        params: {
          source: { type: "tracked|local", required: false, description: "Default: local" },
          name: { type: "string", required: true, description: "Kebab-case board slug" },
          title: { type: "string", required: true },
          subtitle: { type: "string", required: false }
        }
      },
      {
        name: "sync_boards",
        description: "Load *.canvas.json files from canvases/ and .local/canvases/ via host.fs.read"
      }
    ];
    if (Object.keys(state.boards).length > 0) {
      handles.push({
        name: "select_board",
        description: "Quietly open a board by key (<source>/<slug>) or empty string to return to picker",
        params: {
          board: { type: "string", required: true }
        }
      });
    }
    if (active) {
      handles.push({
        name: "place_near",
        description: "Place a typed widget semantically near an anchor widget with automatic sizing when w=0 h=0",
        params: {
          id: { type: "string", required: false },
          title: { type: "string", required: true },
          kind: { type: "note|metric|stack|table|barlist", required: false },
          body: { type: "string", required: false },
          salience: { type: "foreground|normal|background", required: false },
          anchor: { type: "string", required: false, description: "Anchor widget id (empty for first widget)" },
          side: { type: "right|left|below|above", required: false },
          w: { type: "number", required: false },
          h: { type: "number", required: false }
        }
      }, {
        name: "save_board",
        description: "Write active board JSON to canvases/ or .local/canvases/ via host.fs.write"
      });
      if (active.widgets.length > 0) {
        handles.push({
          name: "move_widget",
          description: "Move or resize an existing widget",
          params: {
            id: { type: "string", required: true },
            x: { type: "number", required: false },
            y: { type: "number", required: false },
            w: { type: "number", required: false },
            h: { type: "number", required: false },
            salience: { type: "foreground|normal|background", required: false }
          }
        }, {
          name: "remove_widget",
          description: "Remove a widget and its connected edges",
          params: { id: { type: "string", required: true } }
        }, {
          name: "connect",
          description: "Connect two widgets with a labeled directed edge",
          params: {
            from: { type: "string", required: true },
            to: { type: "string", required: true },
            label: { type: "string", required: false },
            tone: { type: "neutral|accent|warn|danger", required: false }
          }
        }, {
          name: "link_board",
          description: "Link a widget to an existing nested child board",
          params: {
            widget: { type: "string", required: true },
            target: { type: "string", required: true, description: "Target board key (<source>/<slug>)" }
          }
        }, {
          name: "resolve_overlaps",
          description: "Deterministically push overlapping widgets apart to achieve zero-collision geometry"
        });
      }
    }
    return handles;
  }
  return {
    view(route) {
      const normalized = route.startsWith("/") ? route : `/${route}`;
      const parts = normalized.split("/").filter(Boolean);
      let current = activeBoard();
      if (parts[0] === "boards" && parts[1] && parts[2]) {
        const key = `${parts[1]}/${parts[2]}`;
        if (state.boards[key]) {
          current = state.boards[key];
        }
      }
      const boardSummaries = Object.entries(state.boards).map(([key, b]) => {
        const refs = linksOf(key);
        return {
          key,
          source: b.source,
          slug: b.slug,
          title: b.title,
          subtitle: b.subtitle,
          file: boardFilePath(b.source, b.slug),
          widgets: b.widgets.length,
          edges: b.edges.length,
          outgoing: refs.outgoing,
          incoming: refs.incoming
        };
      }).sort((a, b) => a.key.localeCompare(b.key));
      const activeKey = current ? boardKey(current.source, current.slug) : null;
      const activeDetail = current ? {
        key: activeKey,
        source: current.source,
        slug: current.slug,
        title: current.title,
        subtitle: current.subtitle,
        file: boardFilePath(current.source, current.slug),
        widgets: current.widgets,
        edges: current.edges,
        layout: auditBoardLayout(current.widgets, current.edges),
        links: linksOf(activeKey)
      } : null;
      return {
        route: activeKey ? `/boards/${activeKey}` : "/",
        title: current ? `Imagine: ${current.title}` : `Imagine (${boardSummaries.length} boards)`,
        facts: {
          activeBoardKey: activeKey,
          history: state.history,
          boards: boardSummaries,
          active: activeDetail
        },
        handles: buildHandles(current),
        links: boardSummaries.map((b) => `/boards/${b.key}`)
      };
    },
    async act(handle, payload) {
      const data = isRecord(payload) ? payload : {};
      if (handle === "create_board") {
        const sourceRaw = typeof data.source === "string" ? data.source.trim().toLowerCase() : "local";
        if (!VALID_SOURCES.has(sourceRaw)) {
          return { ok: false, status: 422, reason: `invalid source "${sourceRaw}" (expected tracked|local)` };
        }
        const source = sourceRaw;
        const slug = slugify(typeof data.name === "string" ? data.name : "");
        const title = typeof data.title === "string" ? data.title.trim() : "";
        if (!slug || !title) {
          return { ok: false, status: 422, reason: "name (slug) and title are required" };
        }
        const key = boardKey(source, slug);
        if (state.boards[key]) {
          return { ok: false, status: 422, reason: `board "${key}" already exists` };
        }
        const board = {
          source,
          slug,
          title,
          subtitle: typeof data.subtitle === "string" ? data.subtitle.trim() : "",
          widgets: [],
          edges: []
        };
        state.boards[key] = board;
        state.activeBoardKey = key;
        return { ok: true, route: `/boards/${key}`, summary: `created board ${key}` };
      }
      if (handle === "select_board") {
        const raw = typeof data.board === "string" ? data.board.trim() : "";
        if (!raw) {
          state.activeBoardKey = null;
          state.history = [];
          return { ok: true, quiet: true, route: "/", summary: "returned to board picker" };
        }
        if (!state.boards[raw]) {
          return { ok: false, status: 422, reason: `board "${raw}" not found` };
        }
        if (state.activeBoardKey && state.activeBoardKey !== raw) {
          if (state.history[state.history.length - 1] === raw) {
            state.history.pop();
          } else {
            state.history.push(state.activeBoardKey);
          }
        }
        state.activeBoardKey = raw;
        return { ok: true, quiet: true, route: `/boards/${raw}`, summary: `opened board ${raw}` };
      }
      if (handle === "sync_boards") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" };
        }
        let loaded = 0;
        for (const [dir, source] of [
          ["canvases", "tracked"],
          [".local/canvases", "local"]
        ]) {
          let entries = [];
          try {
            const list = await bridge.fs.read({ path: dir, listDir: true, label: "List boards", kind: "read" });
            entries = list.entries ?? [];
          } catch (err) {
            const refusal = hostRefusal(err);
            if (refusal !== null) {
              return { ok: false, status: 422, reason: refusal };
            }
            continue;
          }
          for (const file of entries) {
            if (!file.endsWith(".canvas.json")) {
              continue;
            }
            try {
              const read = await bridge.fs.read({ path: `${dir}/${file}`, label: "Load board", kind: "read" });
              const parsed = JSON.parse(read.content ?? "{}");
              if (isRecord(parsed) && typeof parsed.title === "string") {
                const slug = file.replace(/\.canvas\.json$/, "");
                const key = boardKey(source, slug);
                state.boards[key] = {
                  source,
                  slug,
                  title: parsed.title,
                  subtitle: typeof parsed.subtitle === "string" ? parsed.subtitle : "",
                  widgets: Array.isArray(parsed.widgets) ? parsed.widgets : [],
                  edges: Array.isArray(parsed.edges) ? parsed.edges : []
                };
                loaded += 1;
              }
            } catch {}
          }
        }
        return { ok: true, route: state.activeBoardKey ? `/boards/${state.activeBoardKey}` : "/", summary: `synced ${loaded} boards from workspace` };
      }
      const board = activeBoard();
      if (!board) {
        return { ok: false, status: 422, reason: "no active board — call create_board or select_board first" };
      }
      const activeKey = boardKey(board.source, board.slug);
      if (handle === "save_board") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.write unavailable" };
        }
        const path = boardFilePath(board.source, board.slug);
        try {
          await bridge.fs.write({ path, content: `${JSON.stringify(board, null, 2)}
`, label: "Save board", kind: "change" });
          return { ok: true, route: `/boards/${activeKey}`, summary: `saved ${path}` };
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) };
        }
      }
      if (handle === "place_near") {
        const title = typeof data.title === "string" ? data.title.trim() : "";
        if (!title) {
          return { ok: false, status: 422, reason: "title is required" };
        }
        const rawKind = typeof data.kind === "string" && VALID_KINDS.has(data.kind) ? data.kind : "note";
        const kind = rawKind;
        const body = typeof data.body === "string" ? data.body : "";
        const rawSalience = typeof data.salience === "string" && VALID_SALIENCE.has(data.salience) ? data.salience : "normal";
        const salience = rawSalience;
        const rawSide = typeof data.side === "string" && VALID_SIDES.has(data.side) ? data.side : "right";
        const side = rawSide;
        const autoSize = defaultWidgetSize(kind, body);
        const w = typeof data.w === "number" && data.w > 0 ? Math.round(data.w) : autoSize.w;
        const h = typeof data.h === "number" && data.h > 0 ? Math.round(data.h) : autoSize.h;
        const anchor = typeof data.anchor === "string" && data.anchor.trim() ? data.anchor.trim() : undefined;
        const pos = computeRelativePlacement(board.widgets, anchor, side, w, h);
        const baseId = slugify(typeof data.id === "string" && data.id.trim() ? data.id : title) || `node-${board.widgets.length + 1}`;
        let id = baseId;
        let n = 2;
        while (board.widgets.some((node) => node.id === id)) {
          id = `${baseId}-${n}`;
          n += 1;
        }
        const widget = {
          id,
          title,
          kind,
          body,
          salience,
          x: pos.x,
          y: pos.y,
          w,
          h
        };
        board.widgets.push(widget);
        return { ok: true, route: `/boards/${activeKey}`, summary: `placed widget ${id} (${pos.x},${pos.y})` };
      }
      if (handle === "move_widget") {
        const id = typeof data.id === "string" ? data.id.trim() : "";
        const widget = board.widgets.find((w) => w.id === id);
        if (!widget) {
          return { ok: false, status: 422, reason: `widget "${id}" not found` };
        }
        if (typeof data.x === "number") {
          widget.x = Math.round(data.x);
        }
        if (typeof data.y === "number") {
          widget.y = Math.round(data.y);
        }
        if (typeof data.w === "number" && data.w >= 120) {
          widget.w = Math.round(data.w);
        }
        if (typeof data.h === "number" && data.h >= 64) {
          widget.h = Math.round(data.h);
        }
        if (typeof data.salience === "string" && VALID_SALIENCE.has(data.salience)) {
          widget.salience = data.salience;
        }
        return { ok: true, route: `/boards/${activeKey}`, summary: `updated widget ${id}` };
      }
      if (handle === "remove_widget") {
        const id = typeof data.id === "string" ? data.id.trim() : "";
        const idx = board.widgets.findIndex((w) => w.id === id);
        if (idx === -1) {
          return { ok: false, status: 422, reason: `widget "${id}" not found` };
        }
        board.widgets.splice(idx, 1);
        for (let i = board.edges.length - 1;i >= 0; i -= 1) {
          if (board.edges[i].from === id || board.edges[i].to === id) {
            board.edges.splice(i, 1);
          }
        }
        return { ok: true, route: `/boards/${activeKey}`, summary: `removed widget ${id}` };
      }
      if (handle === "connect") {
        const from = typeof data.from === "string" ? data.from.trim() : "";
        const to = typeof data.to === "string" ? data.to.trim() : "";
        if (!from || !to || from === to) {
          return { ok: false, status: 422, reason: "distinct from and to widget ids are required" };
        }
        if (!board.widgets.some((w) => w.id === from) || !board.widgets.some((w) => w.id === to)) {
          return { ok: false, status: 422, reason: `both "${from}" and "${to}" must exist on board ${activeKey}` };
        }
        const label = typeof data.label === "string" ? data.label.trim() : "";
        const tone = typeof data.tone === "string" && VALID_TONES.has(data.tone) ? data.tone : "neutral";
        const edge = {
          id: `e-${from}-${to}-${board.edges.length + 1}`,
          from,
          to,
          label,
          tone
        };
        board.edges.push(edge);
        return { ok: true, route: `/boards/${activeKey}`, summary: `connected ${from} -> ${to}` };
      }
      if (handle === "link_board") {
        const widgetId = typeof data.widget === "string" ? data.widget.trim() : "";
        const targetKey = typeof data.target === "string" ? data.target.trim() : "";
        const widget = board.widgets.find((w) => w.id === widgetId);
        const target = state.boards[targetKey];
        if (!widget) {
          return { ok: false, status: 422, reason: `widget "${widgetId}" not found` };
        }
        if (!target) {
          return { ok: false, status: 422, reason: `target board "${targetKey}" must exist before linking` };
        }
        widget.link = { source: target.source, slug: target.slug };
        return { ok: true, route: `/boards/${activeKey}`, summary: `linked ${widgetId} -> ${targetKey}` };
      }
      if (handle === "resolve_overlaps") {
        const moved = resolveBoardOverlaps(board.widgets);
        return { ok: true, route: `/boards/${activeKey}`, summary: `resolved overlaps (${moved} adjustments)` };
      }
      return { ok: false, status: 422, reason: `unknown handle "${handle}"` };
    },
    dump() {
      return JSON.parse(JSON.stringify(state));
    },
    load(snapshot) {
      if (!isRecord(snapshot) || !isRecord(snapshot.boards)) {
        state = defaultState();
        return;
      }
      state = {
        activeBoardKey: typeof snapshot.activeBoardKey === "string" ? snapshot.activeBoardKey : null,
        history: Array.isArray(snapshot.history) ? snapshot.history.filter((x) => typeof x === "string") : [],
        boards: JSON.parse(JSON.stringify(snapshot.boards))
      };
    }
  };
}
if (typeof window !== "undefined") {
  window.__surface = createImagineSurface();
}
export {
  createImagineSurface
};
