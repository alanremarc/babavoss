# Surface Protocol Reference

Use this reference when implementing `surface.json`, `surface.ts`, `host.*` capability RPC calls, `dist/` packing, or black-box `story()` tests.

---

## 1. Skill Layout & `surface.json`

```text
<skill-dir>/
├── SKILL.md           # Agent intent & judgment
├── surface.json       # Auto-registration manifest & capability declarations
├── surface.ts         # Phase 1: unconditional logic & window.__surface
├── ui/                # Phase 2: optional browser UI (omit for script-only skills)
└── dist/              # Packed production bundle (SHA-256 hashed for permissions.json)
```

### `surface.json` Manifest

```json
{
  "schemaVersion": 1,
  "name": "example-skill",
  "version": "0.1.0",
  "description": "One-line purpose shown in the http://localhost:7777/ launcher",
  "entry": "./surface.ts",
  "ui": "./ui/index.ts",
  "dist": "./dist",
  "settings": false,
  "capabilities": {
    "host.fs.read": { "paths": ["$WORKSPACE/**"] },
    "host.fs.write": { "paths": ["$WORKSPACE/notes/**"] },
    "host.fs.watch": { "paths": ["$WORKSPACE/src/**"] },
    "host.exec": { "commands": ["git"] },
    "host.net": { "hosts": ["api.github.com"] }
  }
}
```

- Omit `"ui"` for headless script-only skills.
- Omit `"capabilities"` (or leave `{}`) when the skill needs zero host access — default is **deny all**.

---

## 2. Two-Phase Boot & `window.__surface`

Every task runs inside a browser/V8 sandbox at `http://<skill>.<taskId>.localhost:7777/`.

### Phase 1 — Logic (`surface.ts`, unconditional)

Runs in both **headless** (`window.__SURFACE_HEADLESS === true`, Lightpanda or embedded QuickJS-NG via `wazero`) and **real browser** (`!window.__SURFACE_HEADLESS`).

`surface.ts` MUST register `window.__surface` before signaling ready:

```ts
export interface ActContext {
  readonly route?: string
}

export interface SurfaceRuntime {
  view(route: string): ViewSnapshot | Promise<ViewSnapshot>
  act(handle: string, payload?: unknown, context?: ActContext): ActResult | Promise<ActResult>
  dump(): unknown | Promise<unknown>
  load(snapshot: unknown): void | Promise<void>
}
```

- **`view(route)`**: pure projection of current state for `route`. Never mutates domain state. Returns `{ route, title, facts, handles, links? }`. The host formats structured arrays/objects line-by-line, lists required handle parameters before optional (`?`), includes handle signatures on diff additions/changes, and omits old blobs on large fact edits.
- **`act(handle, payload, context?)`**: validates `handle` and `payload` against domain invariants. `context?.route` carries the route the caller acted from so route-scoped handles need not repeat route-fixed arguments.
  - Success: `{ ok: true, quiet?: boolean, route?: string, summary?: string }`. Non-quiet success triggers daemon `gen++` and atomic write-through `dump()` → `save.json`.
  - Refusal: `{ ok: false, status: 422, reason: string }`. State MUST remain untouched; `gen` does NOT advance.
- **`dump()`**: returns JSON-serializable state snapshot (no functions, DOM nodes, or circular refs).
- **`load(snapshot)`**: replaces in-memory state from a prior `dump()` snapshot (used on cold boot, headless→browser lease handoff, and "Load Save" portability).

### Phase 2 — Optional UI (`ui/`, browser-only)

Compile `surface.ts` → `dist/surface.js` (self-contained Phase 1 bundle with zero UI imports) and `ui/` → `dist/ui.js` + `dist/styles.css` so headless QuickJS VMs load only `dist/surface.js` while real browser tabs load both from `dist/index.html`, guarded by `!window.__SURFACE_HEADLESS`:

```ts
if (typeof window !== "undefined" && !window.__SURFACE_HEADLESS) {
  mountMyUi()
}
```

Headless runtimes never load, parse, or execute `ui/` or `dist/ui.js`.

---

## 3. Host Capability RPC (`host.*`)

Skill VMs have **zero ambient host access** (no Node/Bun APIs, no direct filesystem or subprocess execution).

### Wire Channel & Authentication

- Endpoint: `ws://<skill>.<taskId>.localhost:7777/__surface/rpc?token=<launchToken>`
- `launchToken` is freshly minted by the Host Daemon per lease and bound to `(taskId, skill, leaseId)`.
- Every `host.*` call is a JSON-RPC-style request `{ id, method, params }` returning `{ id, ok: true, result }` or `{ id, ok: false, error: { code, message } }`.

### Supported Capabilities

| Method | Behavior |
| --- | --- |
| `host.fs.read` | Read UTF-8/binary file or list directory inside granted path roots |
| `host.fs.write` | Atomic file write / delete inside granted path roots |
| `host.fs.watch` | Stream file-change events inside granted path roots |
| `host.exec` | Spawn allowlisted binary with explicit argv array (never a shell string) |
| `host.net` | Daemon-proxied `fetch` restricted to allowlisted hosts |

### `dist/` Builds, SHA-256 Pinning & Conventional Watcher

- The skill/agent owns compiling `dist/` (`dist/surface.js` Phase 1 + optional `dist/ui.js`, `dist/styles.css`, `dist/index.html`) per the project's stack (or `babavoss/ui` default kit). The Go host serves, hashes, watches, and executes `dist/`.
- The Host Daemon computes a deterministic SHA-256 hash over `dist/` (`bundleSha256`) and matches it against `~/.babavoss/config/permissions.json` / `.baba/permissions*.json`.
- Any change to `dist/` invalidates prior capability grants until re-approved — preventing silent supply-chain or post-grant privilege escalation.
- Conventional watcher paths: `<skill>/SKILL.md`, `<skill>/surface.json`, `<skill>/references/`, and `<skill>/dist/`.
- Every syscall (allowed or denied) is appended to `~/.babavoss/state/audit/<taskId>.jsonl`.

---

## 4. Black-Box Testing with `story()`

Test every skill — visual or script-only — exclusively through its public contract in V8/headless with mock `host.*` handlers:

- **No white-box imports**: never import internal reducers, stores, or classes into a story spec.
- **Assert on observable behavior**:
  1. Initial `view("/")` exposes expected `facts` and offered `handles`.
  2. Valid `act()` calls advance `gen` and update `view()`.
  3. Invalid or unoffered `act()` calls return `422` and leave `gen` and `view()` unchanged.
  4. Stale `--gen` calls return `409` without mutating state.
  5. `dump()` → fresh VM → `load()` yields byte-identical `view()` output.
  6. Mock `host.*` verifies exact capability calls and clean error handling on `E_CAPABILITY_DENIED`.
