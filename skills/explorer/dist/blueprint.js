// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_CAPABILITY_DENIED: "E_CAPABILITY_DENIED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
  E_STALE: "E_STALE",
  E_BROKEN_STATE: "E_BROKEN_STATE",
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

// skills/explorer/pieces.ts
function extractLines(text, start, end) {
  const lines = text.replace(/\r\n/g, `
`).split(`
`);
  const s = Math.max(1, start);
  const e = Math.min(lines.length, Math.max(s, end));
  return lines.slice(s - 1, e).join(`
`);
}
function verifyPieceAgainstText(piece, fileText) {
  if (fileText === null) {
    return { status: "gone" };
  }
  const normalized = fileText.replace(/\r\n/g, `
`);
  const atRange = extractLines(normalized, piece.start, piece.end);
  if (atRange === piece.excerpt) {
    return { status: "hold" };
  }
  if (piece.excerpt.length > 0) {
    const idx = normalized.indexOf(piece.excerpt);
    if (idx >= 0) {
      const startLine = normalized.slice(0, idx).split(`
`).length;
      const span = piece.excerpt.split(`
`).length;
      const endLine = startLine + span - 1;
      return { status: "moved", movedTo: { start: startLine, end: endLine } };
    }
  }
  return { status: "changed" };
}

// skills/explorer/blueprint.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function defaultState() {
  return {
    nextExplorationId: 1,
    nextStrokeId: 1,
    activeExplorationId: null,
    activeTab: "journal",
    currentDir: ".",
    dirEntries: [],
    openFile: null,
    changeBase: "main",
    changeFiles: [],
    changeCommits: [],
    explorations: [],
    strokes: []
  };
}
function createExplorerBlueprint(host) {
  let state = defaultState();
  function getHost() {
    if (host) {
      return host;
    }
    if (typeof window !== "undefined") {
      return window.__babaHost;
    }
    return;
  }
  function activeExploration() {
    return state.explorations.find((e) => e.id === state.activeExplorationId);
  }
  function recordTrace(action, target) {
    const exp = activeExploration();
    if (exp) {
      exp.trace.push({ at: new Date().toISOString(), action, target });
    }
  }
  function buildActions(active) {
    const actions = [
      {
        name: "explore",
        description: "Open a new exploration for one concrete question worth keeping",
        params: {
          question: { type: "string", required: true }
        }
      },
      {
        name: "list_dir",
        description: "List files in a home directory via host.fs.read",
        params: {
          path: { type: "string", required: false, description: "Relative directory path (default: .)" }
        }
      },
      {
        name: "read_file",
        description: "Open a home file in the reader via host.fs.read and record a trace entry",
        params: {
          path: { type: "string", required: true }
        }
      },
      {
        name: "read_change",
        description: "Inspect changed files and commits against a base ref via host.exec (git)",
        params: {
          base: { type: "string", required: false, description: "Base git ref (default: main)" }
        }
      },
      {
        name: "add_stroke",
        description: "Add a directory-altitude change stroke to the plan",
        params: {
          area: { type: "string", required: true, description: "Directory or module boundary" },
          intent: { type: "string", required: true, description: "What changes in this boundary" },
          files: { type: "string", required: false, description: "Comma-separated key files" }
        }
      },
      {
        name: "focus_tab",
        description: "Quietly switch active pane tab (journal|reader|change)",
        params: {
          tab: { type: "journal|reader|change", required: true }
        }
      }
    ];
    if (state.explorations.length > 0) {
      actions.push({
        name: "select_exploration",
        description: "Quietly focus an exploration by id",
        params: { id: { type: "number", required: true } }
      }, {
        name: "verify_pieces",
        description: "Re-read home files for all kept pieces to stamp hold|moved|changed|gone"
      });
    }
    if (active) {
      actions.push({
        name: "keep",
        description: "Stamp a decisive line range into the active exploration with why it decides the answer",
        params: {
          path: { type: "string", required: true },
          start: { type: "number", required: true },
          end: { type: "number", required: true },
          why: { type: "string", required: true },
          excerpt: { type: "string", required: false, description: "Optional explicit snippet if file wasn't read via host.fs" }
        }
      }, {
        name: "answer",
        description: "Settle the active exploration's question with a concise answer",
        params: {
          text: { type: "string", required: true }
        }
      });
    }
    if (state.strokes.length > 0) {
      actions.push({
        name: "toggle_stroke",
        description: "Mark a stroke done or pending",
        params: {
          id: { type: "number", required: true },
          done: { type: "boolean", required: true }
        }
      });
    }
    return actions;
  }
  return {
    view(route) {
      const normalized = route.startsWith("/") ? route : `/${route}`;
      const active = activeExploration() ?? null;
      return {
        route: normalized,
        title: active ? `Explorer: ${active.question}` : `Explorer (${state.explorations.length} explorations)`,
        facts: {
          activeTab: state.activeTab,
          currentDir: state.currentDir,
          dirEntries: state.dirEntries,
          openFile: state.openFile,
          change: {
            base: state.changeBase,
            files: state.changeFiles,
            commits: state.changeCommits
          },
          activeExplorationId: active?.id ?? null,
          active,
          explorations: state.explorations.map((e) => ({
            id: e.id,
            question: e.question,
            answered: e.answer.length > 0,
            pieces: e.pieces.length,
            stalePieces: e.pieces.filter((p) => p.status !== "hold").length
          })),
          strokes: state.strokes
        },
        actions: buildActions(active ?? undefined),
        links: ["/journal", "/reader", "/change"]
      };
    },
    async act(action, payload) {
      const data = isRecord(payload) ? payload : {};
      if (action === "explore") {
        const question = typeof data.question === "string" ? data.question.trim() : "";
        if (!question) {
          return { ok: false, status: 422, reason: "question is required" };
        }
        const exp = {
          id: state.nextExplorationId,
          question,
          answer: "",
          createdAt: new Date().toISOString(),
          trace: [{ at: new Date().toISOString(), action: "explore", target: question }],
          pieces: [],
          nextPieceId: 1
        };
        state.nextExplorationId += 1;
        state.explorations.unshift(exp);
        state.activeExplorationId = exp.id;
        state.activeTab = "journal";
        return { ok: true, route: "/journal", summary: `opened exploration #${exp.id}` };
      }
      if (action === "select_exploration") {
        const id = typeof data.id === "number" ? data.id : Number(data.id);
        const target = state.explorations.find((e) => e.id === id);
        if (!target) {
          return { ok: false, status: 422, reason: `exploration #${String(data.id)} not found` };
        }
        state.activeExplorationId = target.id;
        return { ok: true, quiet: true, route: "/journal", summary: `focused exploration #${target.id}` };
      }
      if (action === "focus_tab") {
        const tab = typeof data.tab === "string" ? data.tab : "";
        if (tab !== "journal" && tab !== "reader" && tab !== "change") {
          return { ok: false, status: 422, reason: `invalid tab "${tab}"` };
        }
        state.activeTab = tab;
        return { ok: true, quiet: true, route: `/${tab}`, summary: `focused ${tab}` };
      }
      if (action === "list_dir") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" };
        }
        const dirPath = typeof data.path === "string" && data.path.trim() ? data.path.trim() : ".";
        try {
          const res = await bridge.fs.read({ path: dirPath, listDir: true, label: "List files", kind: "read" });
          state.currentDir = dirPath;
          state.dirEntries = [...res.entries ?? []].filter((name) => name !== ".git" && name !== "node_modules");
          recordTrace("list_dir", dirPath);
          return { ok: true, route: "/", summary: `listed ${state.dirEntries.length} entries in ${dirPath}` };
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) };
        }
      }
      if (action === "read_file") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" };
        }
        const filePath = typeof data.path === "string" ? data.path.trim() : "";
        if (!filePath) {
          return { ok: false, status: 422, reason: "path is required" };
        }
        try {
          const res = await bridge.fs.read({ path: filePath, label: "Open file", kind: "read" });
          const content = res.content ?? "";
          const lines = content.replace(/\r\n/g, `
`).split(`
`);
          state.openFile = { path: filePath, lines, totalLines: lines.length };
          state.activeTab = "reader";
          recordTrace("read_file", filePath);
          return { ok: true, route: "/reader", summary: `read ${filePath} (${lines.length} lines)` };
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) };
        }
      }
      if (action === "read_change") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.exec unavailable" };
        }
        const base = typeof data.base === "string" && data.base.trim() ? data.base.trim() : "main";
        try {
          const filesRes = await bridge.exec({ command: "git", args: ["diff", "--name-status", base], label: "Read changed files", kind: "read" });
          const logRes = await bridge.exec({ command: "git", args: ["log", "--oneline", `${base}..HEAD`], label: "Read commits", kind: "read" });
          state.changeBase = base;
          state.changeFiles = filesRes.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          state.changeCommits = logRes.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
          state.activeTab = "change";
          recordTrace("read_change", base);
          return {
            ok: true,
            route: "/change",
            summary: `read change vs ${base} (${state.changeFiles.length} files, ${state.changeCommits.length} commits)`
          };
        } catch (err) {
          return { ok: false, status: 422, reason: err instanceof Error ? err.message : String(err) };
        }
      }
      if (action === "add_stroke") {
        const area = typeof data.area === "string" ? data.area.trim() : "";
        const intent = typeof data.intent === "string" ? data.intent.trim() : "";
        if (!area || !intent) {
          return { ok: false, status: 422, reason: "both area and intent are required" };
        }
        const files = typeof data.files === "string" ? data.files.split(",").map((s) => s.trim()).filter(Boolean) : [];
        const stroke = {
          id: state.nextStrokeId,
          area,
          intent,
          files,
          done: false
        };
        state.nextStrokeId += 1;
        state.strokes.push(stroke);
        return { ok: true, route: "/change", summary: `added stroke #${stroke.id} (${area})` };
      }
      if (action === "toggle_stroke") {
        const id = typeof data.id === "number" ? data.id : Number(data.id);
        const stroke = state.strokes.find((s) => s.id === id);
        if (!stroke) {
          return { ok: false, status: 422, reason: `stroke #${String(data.id)} not found` };
        }
        stroke.done = Boolean(data.done);
        return { ok: true, route: "/change", summary: `stroke #${stroke.id} -> ${stroke.done ? "done" : "pending"}` };
      }
      if (action === "verify_pieces") {
        const bridge = getHost();
        if (!bridge) {
          return { ok: false, status: 422, reason: "host.fs.read unavailable" };
        }
        let checked = 0;
        let stale = 0;
        for (const exp of state.explorations) {
          for (const piece of exp.pieces) {
            checked += 1;
            let text = null;
            try {
              const read = await bridge.fs.read({ path: piece.path, label: "Check kept piece", kind: "read" });
              text = typeof read.content === "string" ? read.content : null;
            } catch (err) {
              const refusal = hostRefusal(err);
              if (refusal !== null) {
                return { ok: false, status: 422, reason: refusal };
              }
              text = null;
            }
            const verdict = verifyPieceAgainstText(piece, text);
            piece.status = verdict.status;
            if (verdict.movedTo) {
              piece.movedTo = verdict.movedTo;
            } else {
              delete piece.movedTo;
            }
            if (verdict.status !== "hold") {
              stale += 1;
            }
          }
        }
        return { ok: true, route: "/journal", summary: `verified ${checked} pieces (${stale} changed/moved/gone)` };
      }
      const exp = activeExploration();
      if (!exp) {
        return { ok: false, status: 422, reason: "no active exploration — call explore first" };
      }
      if (action === "keep") {
        const path = typeof data.path === "string" ? data.path.trim() : "";
        const start = typeof data.start === "number" ? data.start : Number(data.start);
        const end = typeof data.end === "number" ? data.end : Number(data.end);
        const why = typeof data.why === "string" ? data.why.trim() : "";
        if (!path || !why || !Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
          return { ok: false, status: 422, reason: "path, valid 1-based start<=end, and why are required" };
        }
        let excerpt = typeof data.excerpt === "string" ? data.excerpt : "";
        if (!excerpt && state.openFile?.path === path) {
          excerpt = extractLines(state.openFile.lines.join(`
`), start, end);
        }
        if (!excerpt) {
          const bridge = getHost();
          if (bridge) {
            try {
              const file = await bridge.fs.read({ path, label: "Read kept piece", kind: "read" });
              if (typeof file.content === "string") {
                excerpt = extractLines(file.content, start, end);
              }
            } catch {}
          }
        }
        const piece = {
          id: exp.nextPieceId,
          path,
          start,
          end,
          why,
          excerpt,
          status: "hold"
        };
        exp.nextPieceId += 1;
        exp.pieces.push(piece);
        recordTrace("keep", `${path}:${start}-${end}`);
        return { ok: true, route: "/journal", summary: `kept piece #${piece.id} (${path}:${start}-${end})` };
      }
      if (action === "answer") {
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (!text) {
          return { ok: false, status: 422, reason: "answer text cannot be empty" };
        }
        exp.answer = text;
        recordTrace("answer", text.slice(0, 60));
        return { ok: true, route: "/journal", summary: `settled exploration #${exp.id}` };
      }
      return { ok: false, status: 422, reason: `unknown action "${action}"` };
    },
    dump() {
      return JSON.parse(JSON.stringify(state));
    },
    load(snapshot) {
      if (!isRecord(snapshot)) {
        state = defaultState();
        return;
      }
      state = {
        nextExplorationId: typeof snapshot.nextExplorationId === "number" ? snapshot.nextExplorationId : 1,
        nextStrokeId: typeof snapshot.nextStrokeId === "number" ? snapshot.nextStrokeId : 1,
        activeExplorationId: typeof snapshot.activeExplorationId === "number" ? snapshot.activeExplorationId : null,
        activeTab: snapshot.activeTab === "reader" || snapshot.activeTab === "change" ? snapshot.activeTab : "journal",
        currentDir: typeof snapshot.currentDir === "string" ? snapshot.currentDir : ".",
        dirEntries: Array.isArray(snapshot.dirEntries) ? snapshot.dirEntries.filter((x) => typeof x === "string") : [],
        openFile: isRecord(snapshot.openFile) ? JSON.parse(JSON.stringify(snapshot.openFile)) : null,
        changeBase: typeof snapshot.changeBase === "string" ? snapshot.changeBase : "main",
        changeFiles: Array.isArray(snapshot.changeFiles) ? snapshot.changeFiles.filter((x) => typeof x === "string") : [],
        changeCommits: Array.isArray(snapshot.changeCommits) ? snapshot.changeCommits.filter((x) => typeof x === "string") : [],
        explorations: Array.isArray(snapshot.explorations) ? JSON.parse(JSON.stringify(snapshot.explorations)) : [],
        strokes: Array.isArray(snapshot.strokes) ? JSON.parse(JSON.stringify(snapshot.strokes)) : []
      };
    }
  };
}
if (typeof window !== "undefined") {
  window.__baba = createExplorerBlueprint();
}
export {
  createExplorerBlueprint
};
