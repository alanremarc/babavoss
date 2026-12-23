// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_NOT_DECLARED: "E_NOT_DECLARED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
  E_STALE: "E_STALE",
  E_BROKEN_STATE: "E_BROKEN_STATE",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_RUNS_ELSEWHERE: "E_RUNS_ELSEWHERE",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_PROGRAM_FAILED: "E_PROGRAM_FAILED",
  E_INTERNAL: "E_INTERNAL"
};
// sdk/core/calls.ts
var REFUSAL_CODES = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_NOT_DECLARED];
// sdk/core/global-scope.ts
function getScope() {
  return typeof window !== "undefined" ? window : globalThis;
}

// sdk/core/program.ts
function registerBaba(program) {
  getScope().__baba = program;
  return program;
}
function getHost() {
  const host = getScope().__babaHost;
  if (!host) {
    throw new Error("window.__babaHost is not there: this code is not the program of a baba");
  }
  return host;
}
// tests/fixtures/notes/blueprint.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function texts(value) {
  return Array.isArray(value) ? value.filter((x) => typeof x === "string") : [];
}
function reasonOf(err) {
  return err instanceof Error ? err.message : String(err);
}
function refusal(reason) {
  return { ok: false, status: 422, reason };
}
function createSharedNotes() {
  let notes = [];
  let version = "";
  let problem = null;
  let watching = false;
  let outdated = true;
  async function pull(retry = false) {
    if (!outdated && !(retry && problem)) {
      return;
    }
    outdated = false;
    try {
      if (!watching) {
        await getHost().blueprint.watch((change) => {
          outdated ||= problem !== null || change.version !== version;
        });
        watching = true;
      }
      const next = await getHost().blueprint.read();
      if (next.state !== null && !isRecord(next.state)) {
        throw new Error("the blueprint state of notes holds no notes");
      }
      notes = next.state === null ? [] : texts(next.state.notes);
      version = next.version;
      problem = null;
    } catch (err) {
      problem = reasonOf(err);
    }
  }
  async function add(text) {
    for (let attempt = 1;; attempt += 1) {
      await pull(true);
      if (problem) {
        return refusal(problem);
      }
      const next = [...notes, text];
      try {
        version = (await getHost().blueprint.write({ state: { notes: next }, version })).version;
        notes = next;
        return null;
      } catch (err) {
        const stale = err instanceof Error && err.shape?.code === "E_STALE";
        if (!stale || attempt === 2) {
          return refusal(reasonOf(err));
        }
        outdated = true;
      }
    }
  }
  return {
    get notes() {
      return notes;
    },
    get problem() {
      return problem;
    },
    pull,
    add
  };
}
function createNotes() {
  const empty = () => ({ notes: [], picked: null, last: null, tree: null });
  let state = empty();
  const shared = createSharedNotes();
  return {
    form: "notes/1",
    about: {
      name: "notes",
      description: "A test program: notes of one baba, and notes shared by the babas of a home",
      version: "0.1.0",
      calls: [{ call: "host.exec", label: "Read git state", kind: "read" }]
    },
    async view(route) {
      await shared.pull();
      const one = /^\/own\/(\d+)$/.exec(route);
      if (one) {
        const text = state.notes[Number(one[1]) - 1];
        return { route, title: text ?? "No such note", facts: text === undefined ? { found: false } : { text }, actions: [] };
      }
      return {
        route: "/",
        title: `Notes (${state.notes.length + shared.notes.length})`,
        facts: {
          own: state.notes,
          shared: shared.notes,
          picked: state.picked,
          ...state.tree ? { tree: state.tree } : {},
          ...shared.problem ? { problem: `Shared notes cannot be read: ${shared.problem}` } : {}
        },
        actions: [
          {
            name: "add",
            description: "Add a note: own is kept by this baba, shared by every baba of this skill in the home",
            params: {
              text: { type: "string", required: true, description: "What the note says" },
              to: { type: "string", description: "own (default) or shared" }
            }
          },
          { name: "pick", description: "Mark one of the own notes", params: { n: { type: "number", required: true, description: "Its number, from 1" } } },
          { name: "where", description: "Read which commit and branch the home is on" }
        ],
        links: state.notes.map((_, i) => `/own/${i + 1}`)
      };
    },
    async act(action, payload) {
      const data = isRecord(payload) ? payload : {};
      if (action === "add") {
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (!text) {
          return refusal("text is required");
        }
        if (data.to === "shared") {
          const refused = await shared.add(text);
          if (refused) {
            return refused;
          }
        } else if (data.to === undefined || data.to === "own") {
          state.notes.push(text);
        } else {
          return refusal(`to is "own" or "shared", not "${String(data.to)}"`);
        }
        state.last = text;
        return { ok: true, summary: `added "${text}"` };
      }
      if (action === "pick") {
        const n = Number(data.n);
        if (!Number.isInteger(n) || n < 1 || n > state.notes.length) {
          return refusal(`there is no own note ${String(data.n)}`);
        }
        state.picked = n;
        return { ok: true, quiet: true, summary: `picked ${n}` };
      }
      if (action === "where") {
        const git = (...args) => getHost().exec({ command: "git", args, label: "Read git state" });
        const head = await git("rev-parse", "--short", "HEAD");
        const branch = await git("rev-parse", "--abbrev-ref", "HEAD");
        const status = await git("status", "--porcelain");
        state.tree = `${head.stdout.trim()} on ${branch.stdout.trim()}${status.stdout.trim() ? ", with changes" : ""}`;
        return { ok: true, summary: state.tree };
      }
      return refusal(`unknown action ${action}`);
    },
    dump() {
      return JSON.parse(JSON.stringify(state));
    },
    boot(found) {
      const saved = found?.body;
      state = isRecord(saved) ? {
        notes: texts(saved.notes),
        picked: typeof saved.picked === "number" ? saved.picked : null,
        last: typeof saved.last === "string" ? saved.last : null,
        tree: typeof saved.tree === "string" ? saved.tree : null
      } : empty();
    }
  };
}
registerBaba(createNotes());
