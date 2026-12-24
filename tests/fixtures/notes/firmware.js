// sdk/contracts/errors.ts
var ERROR_CODES = {
  E_NOT_DECLARED: "E_NOT_DECLARED",
  E_DECLINED: "E_DECLINED",
  E_OFF: "E_OFF",
  E_WAITING: "E_WAITING",
  E_NOT_FOUND: "E_NOT_FOUND",
  E_INVALID_REQUEST: "E_INVALID_REQUEST",
  E_RUNS_ELSEWHERE: "E_RUNS_ELSEWHERE",
  E_UNAUTHORIZED: "E_UNAUTHORIZED",
  E_FIRMWARE_FAILED: "E_FIRMWARE_FAILED",
  E_INTERNAL: "E_INTERNAL"
};
// sdk/core/calls.ts
var REFUSAL_CODES = [ERROR_CODES.E_DECLINED, ERROR_CODES.E_OFF, ERROR_CODES.E_NOT_DECLARED];
// sdk/core/global-scope.ts
function getScope() {
  return typeof window !== "undefined" ? window : globalThis;
}

// sdk/core/firmware.ts
function registerBaba(firmware) {
  getScope().__baba = firmware;
  return firmware;
}
function getHost() {
  const host = getScope().__babaHost;
  if (!host) {
    throw new Error("window.__babaHost is not there: this code is not the firmware of a baba");
  }
  return host;
}
// tests/fixtures/notes/firmware.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function texts(value) {
  return Array.isArray(value) ? value.filter((x) => typeof x === "string") : [];
}
function refusal(reason) {
  return { ok: false, status: 422, reason };
}
function createNotes() {
  const empty = () => ({ notes: [], picked: null, last: null, tree: null });
  let state = empty();
  return {
    form: "notes/1",
    about: {
      name: "notes",
      description: "Test firmware: the notes of one baba, and a file it writes one to",
      version: "0.1.0",
      paths: { write: ["$BABA_FOLDER/notes.txt"] },
      calls: [
        { call: "host.exec", label: "Read git state", kind: "read" },
        { call: "host.fs.write", label: "Write notes.txt", kind: "change" }
      ]
    },
    async view(route) {
      const one = /^\/own\/(\d+)$/.exec(route);
      if (one) {
        const text = state.notes[Number(one[1]) - 1];
        return { route, title: text ?? "No such note", facts: text === undefined ? { found: false } : { text }, actions: [] };
      }
      return {
        route: "/",
        title: `Notes (${state.notes.length})`,
        facts: {
          own: state.notes,
          picked: state.picked,
          ...state.tree ? { tree: state.tree } : {}
        },
        actions: [
          {
            name: "add",
            description: "Add a note",
            params: { text: { type: "string", required: true, description: "What the note says" } }
          },
          {
            name: "write",
            description: "Write one note to notes.txt in the folder, in place of what it holds",
            params: { text: { type: "string", required: true, description: "What the note says" } }
          },
          { name: "pick", description: "Mark one of the own notes", params: { n: { type: "number", required: true, description: "Its number, from 1" } } },
          { name: "where", description: "Read which commit and branch the folder is on" }
        ],
        links: state.notes.map((_, i) => `/own/${i + 1}`)
      };
    },
    async act(action, payload) {
      const data = isRecord(payload) ? payload : {};
      if (action === "add" || action === "write") {
        const text = typeof data.text === "string" ? data.text.trim() : "";
        if (!text) {
          return refusal("text is required");
        }
        if (action === "write") {
          await getHost().fs.write({ path: "notes.txt", content: `${text}
`, label: "Write notes.txt" });
        } else {
          state.notes.push(text);
        }
        state.last = text;
        return { ok: true, summary: `${action === "add" ? "added" : "wrote"} "${text}"` };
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
