# Baba Studio (Baba VOSS) — Architecture & Design

Baba Studio is a minimalist **Page-First Browser-Runtime Skill OS**. It gives AI agents and humans a shared, stateful execution surface for every skill: a **single Host Daemon** (`127.0.0.1:7777`) serving a multi-route viewer studio, live-reloading skill bundles on source edits, enforcing human-only OS/network permission gating and audit logging, and routing agent CLI calls (`baba`) to concrete browser or headless **Pages** (`pageId`).

Design leads code. Every module, wire message, and file layout must match the invariants and vocabulary in this document.

> **Page-First Revision (v0.2):** Abstract `(session, skill)` slots are replaced by concrete **`pageId`** sessions (`http://<skill>.<pageId>.localhost:<port>/`). An agent obtains a `pageId` by attaching to an existing browser tab (`baba pages`), opening a new tab (`baba open <skill>`), or opening headless (`baba open <skill> --headless`). Opening a headless `pageId` in a browser promotes it seamlessly with state intact. Every non-quiet `gen++` auto-checkpoints to `saves/<pageId>.save.json`, and closed pages remain resumable by `pageId`.

---

## 1. Core Thesis & Architectural Split

Traditional agent tooling forces a false choice between brittle headless scripts (invisible to humans) and heavyweight framework-coupled UIs (privileged, hard to sandbox, locked to one frontend stack).

Baba Studio splits the system across a strict kernel/user-space boundary:

| Plane | Component | Authority | Responsibility |
| --- | --- | --- | --- |
| **Kernel** | **Baba Studio Host** (`127.0.0.1:7777`, single resident Bun process) | Full host OS access (brokered via policy) | Multi-route Studio SPA (`/skills`, `/pages/<pageId>`, `/permissions`, `/audit`), `<skill>.<pageId>.localhost` routing with `frame-ancestors` CSP, `SkillWatcher` live code reload (`dump → rebuild → reload → load`), `PageRegistry` (`pageId`), auto-checkpoint `saves/<pageId>.save.json`, human-only capability gate + hash pinning, Host Capability RPC, append-only `audit/<pageId>.jsonl`, CLI net-diff state, `HeadlessRuntime` lifecycle. |
| **User Space** | **Page VM** (Real Browser Tab/Frame or Headless Lightpanda/Worker) | **Zero ambient authority** (browser sandbox) | Runs a skill's web bundle (`surface.ts` + optional `ui/`). Holds live domain state, computes `view(route)`, validates & executes `act(handle, payload)`, serializes `dump()` / hydrates `load(snapshot)`, calls `host.*` only through granted RPC. |

### Pluggable `HeadlessRuntime` Port

When a `pageId` runs headless (or when an agent reads a closed checkpointed `pageId`), the daemon runs the Page VM behind a `HeadlessRuntime` port (`src/contracts/`):

1. **Lightpanda CDP adapter (default)**: runs the skill in [Lightpanda](https://lightpanda.io/) (Zig + V8 headless browser) over Chrome DevTools Protocol (`Runtime.evaluate`, page navigation, console/error forwarding). Fast startup, tiny memory footprint, real V8 + DOM semantics.
2. **Isolated Worker/JS fallback adapter**: runs `surface.ts` inside an isolated Bun `Worker` (with browser globals stubbed and `window.__SURFACE_HEADLESS = true`, zero host/Bun globals exposed to skill code). Enables CI, zero-binary environments, and fast unit/story runs when Lightpanda is absent.

Both adapters satisfy the identical `HeadlessRuntime` contract and execute the same Phase 1 boot path.

---

## 2. Origin Isolation & URL Topology (`*.localhost:7777`)

Baba Studio uses RFC 6761 `*.localhost` loopback resolution (native in Chromium, Firefox, Safari, and Lightpanda with zero `/etc/hosts` or DNS configuration).

| URL | Served Content | Purpose |
| --- | --- | --- |
| `http://localhost:7777/` (`/skills`, `/pages/<pageId>`, `/permissions`, `/audit`) | **Baba Studio Viewer** (multi-route SPA) | Rail of open pages, discovered skills, and saved closed checkpoints; cross-origin framed stage for active pages; human-only permissions gate; live audit & diagnostics. |
| `http://<skill>.<pageId>.localhost:7777/` | Skill's packed `dist/` (or live-rebuilt dev cache) | Serves the skill web app at **root `/`**. Full browser origin isolation per `pageId` with `Content-Security-Policy: frame-ancestors http://localhost:7777`. |
| `ws://<skill>.<pageId>.localhost:7777/__surface/rpc?token=<launchToken>` | **Host Capability & Page RPC** | Per-launch authenticated WebSocket carrying page handshakes, daemon→VM `view`/`act`/`dump`/`reload` calls, follower sync, and VM→daemon `host.*` capability syscalls. |

### Why Subdomain Origins Matter

- **Root-relative everything**: vendor libraries, ES modules, CSS, fonts, WASM binaries, Web Workers, and SPA routers all resolve cleanly at `/` with zero path-rewriting hacks.
- **True origin boundary**: browser `localStorage`, IndexedDB, caches, and cookies are isolated per `(session, skill)` — one skill cannot read another skill's origin storage or forge another skill's RPC token.
- **Dev vs. packed parity**: in dev mode the daemon runs on-demand `Bun.build` into memory/cache; in packed mode it serves the immutable `dist/` directory. The URL shape and runtime contract are identical.

---

## 3. Uniform Skill Model & Two-Phase Boot

Interactive visual skills and headless automation scripts share **one uniform contract**.

### Skill Directory Shape

```text
<skill-dir>/
├── SKILL.md           # Agent-facing intent, taste, and when to invoke
├── surface.json       # Manifest: name, entry, dist, capabilities, description
├── surface.ts         # Phase 1: domain state + window.__surface (required)
├── ui/                # Phase 2: optional browser UI (React, Three.js, Canvas, vanilla...)
└── dist/              # Packed production bundle (hashed for permissions.json)
```

A **script-only skill** simply omits `ui/`. It still declares `surface.json`, boots `surface.ts` in V8/headless, calls granted `host.*` capabilities, exposes `view`/`act` handles to `baba`, checkpoints state if needed, and is tested black-box via `story()`.

### Two-Phase Boot Sequence

Every skill entry HTML/JS executes two explicit phases inside the browser engine:

1. **Phase 1 — Logic (unconditional; runs in Lightpanda, Worker fallback, and Real Browser)**:
   - Evaluates `surface.ts`.
   - Connects the daemon lease/RPC channel (when launched by the daemon) and awaits initial `load(snapshot)` if a `save.json` checkpoint exists.
   - Registers the required global contract:
     ```ts
     window.__surface = {
       view(route: string): ViewSnapshot | Promise<ViewSnapshot>
       act(handle: string, payload?: unknown): ActResult | Promise<ActResult>
       dump(): unknown | Promise<unknown>
       load(snapshot: unknown): void | Promise<void>
     }
     ```
   - Signals ready to the Host Daemon.

2. **Phase 2 — Visual UI (browser-only)**:
   - Guarded strictly by `if (!window.__SURFACE_HEADLESS)`.
   - Dynamically mounts `ui/` (arbitrary vendor libraries, frameworks, WebGL/Three.js, Canvas, SVG, or vanilla DOM).
   - Obeys **UI-follows-View**: renders only `facts` from `view()`, enables controls only for offered `handles`, dispatches mutations exclusively through `act()` on explicit user gestures, and holds zero shadow domain state.

### View & Action Contract

- **`view(route)`** returns a deterministic, serializable `ViewSnapshot`:
  - `route`: canonical route string (e.g. `"/"`, `"/items/42"`).
  - `title`: short human/agent title for the current route.
  - `facts`: structured, high-signal current truth (kept concise — view byte size is audited).
  - `handles`: explicit map/list of currently valid actions (`name`, `description`, optional input schema/hint). If an action is not valid in the current state, it MUST NOT be offered.
  - `links` (optional): navigable sub-routes from this view.
- **`act(handle, payload)`** attempts one domain transition:
  - **Success (`200`)**: mutates state. Returns `{ ok: true, quiet?: boolean, route?: string, summary?: string }`. Non-quiet mutations increment `gen` and trigger write-through checkpointing.
  - **Refusal (`422`)**: domain invariant or unknown/unoffered handle rejected the action. State is unchanged, `gen` does NOT increment, returns `{ ok: false, status: 422, reason: string }`.
- **`dump()` / `load(snapshot)`**: pure JSON-serializable state snapshot used for write-through checkpointing, lease handoff, crash recovery, and portable "Load Save" transfers.

---

## 4. Single Active Leader Lease

For any page (`pageId`), the Host Daemon enforces a **Single Active Leader Lease**. Exactly one VM instance owns mutation authority at any moment.

```text
                ┌─────────────────────┐
                │        IDLE         │  (state on disk in save.json)
                └──────────┬──────────┘
                           │
         ┌─────────────────┴─────────────────┐
         │ baba CLI request                  │ person opens browser tab
         ▼                                   ▼
┌─────────────────────┐             ┌─────────────────────┐
│   HEADLESS LEADER   │ ──tab opens─▶│   BROWSER LEADER    │
│ (Lightpanda/Worker) │  drain+stop │   (Real Browser)    │
└──────────┬──────────┘             └──────────┬──────────┘
           │ idle timeout /                    │ ▲
           │ shutdown                          │ │ 2nd tab: follower
           ▼                                   │ │ (or steals lease,
┌─────────────────────┐                        │ │  demoting prior
│        IDLE         │◀── last tab closes ────┘ │  leader)
└─────────────────────┘                          ▼
                                    ┌─────────────────────┐
                                    │   BROWSER FOLLOWER  │
                                    │ (renders live view, │
                                    │  proxies gestures)  │
                                    └─────────────────────┘
```

### Lease Transitions

1. **Cold start (CLI first)**: Daemon starts `HeadlessRuntime` for `pageId`, passes `save.json` via `load()`, grants leader lease, serves `view`/`act`.
2. **Human takes over (tab opens while headless is leader)**:
   - Daemon pauses incoming mutations for `pageId` (brief single-flight queue).
   - Drains in-flight `act`, calls `dump()`, writes `save.json`, and terminates the headless runtime instance.
   - Issues a fresh `launchToken` and leader lease to the real browser tab; hydrates it from the flushed `save.json`.
   - Resumes queued requests against the real browser tab (the human sees agent actions animate live in real time).
3. **Second browser tab opens**:
   - By default connects as a **follower**: receives pushed `view` updates and forwards user gestures (`act`) through the daemon to the current leader.
   - May explicitly request **lease steal**: daemon demotes the prior tab to follower, flushes `dump()` → `save.json`, and promotes the requesting tab to leader.
4. **Last browser tab closes**:
   - Daemon already holds the latest write-through `save.json` from the last non-quiet `gen++` (and accepts a final best-effort flush on `beforeunload`/socket close).
   - Lease returns to `IDLE`. The next `baba` call boots `HeadlessRuntime` from `save.json` seamlessly.
5. **Human-first opening (tab opens before agent touches the skill)**:
   - Person opens a skill from `http://localhost:7777/`.
   - Browser tab becomes leader immediately; daemon records a pending notice `opened by person: <skill> (<pageId>)` (and similarly `closed by person: <skill> (<pageId>)` on tab close).
   - On the agent's very next `baba` call, the daemon attaches the notice to the response envelope so the agent learns immediately what the person opened.

---

## 5. Write-Through Checkpointing (`save.json`)

Every non-quiet mutation executes an atomic write-through sequence before the daemon returns `200`:

1. Leader executes `act(handle, payload)` and returns `{ ok: true, quiet: false }`.
2. Daemon increments `gen` (`gen = gen + 1`).
3. Daemon calls `dump()` on the leader.
4. Daemon writes `{ schemaVersion, pageId, skill, gen, savedAt, state }` atomically (`write temp → fsync → rename`) to:
   ```text
   ~/.surface/saves/<pageId>.save.json
   ```
5. Daemon acknowledges the `act` with the new `gen` and pushes updated views to any followers.

### Properties

- **Crash safety**: killing a browser tab, Lightpanda, or the daemon never loses an acknowledged mutation.
- **Quiet actions**: explicitly ephemeral interactions (`quiet: true`, e.g., switching an inspection tab or toggling a local fold) do not increment `gen` and do not rewrite `save.json`.
- **"Load Save" portability**: a `save.json` file is self-contained JSON. Copying it into another session (or importing it via CLI/launcher) restores the exact skill state via `load()` — enabling reproducible bug reports, branching experiments, and handoffs between sessions.

---

## 6. Default-Deny Host Capability RPC

Skill VMs run in a browser sandbox with **zero ambient host access**. All interaction with the local machine flows through explicit, default-deny **Host Capability RPC**.

### Capability Surface

Skills declare required capabilities in `surface.json`:

| Capability | Purpose | Scope Constraints |
| --- | --- | --- |
| `host.fs.read` | Read files / list directories | Allowed path roots / globs (workspace-relative or explicit paths) |
| `host.fs.write` | Write / create / remove files | Allowed path roots / globs |
| `host.fs.watch` | Subscribe to filesystem change events | Allowed path roots / globs |
| `host.exec` | Execute external binaries | Explicit executable allowlist + optional arg constraints + working directory scope |
| `host.net` | Outbound HTTP/fetch proxied by daemon | Explicit host/origin allowlist (prevents uncontrolled exfiltration) |

### Hash Pinning (`~/.surface/permissions.json`)

Grants are **never** stored by skill name alone. Every grant in `~/.surface/permissions.json` is pinned to the **SHA-256 hash of the skill's packed `dist/` bundle** (`bundleSha256`):

```json
{
  "schemaVersion": 1,
  "grants": {
    "<skill-name>": {
      "bundleSha256": "<sha256-hex>",
      "grantedAt": "2026-12-17T20:00:00Z",
      "capabilities": {
        "host.fs.read": { "paths": ["$WORKSPACE/**"] }
      }
    }
  }
}
```

- If a skill's `dist/` changes (upgrade, edit, or tampering), its `bundleSha256` changes and all prior grants become invalid until explicitly re-approved.
- In dev mode (unpacked source), grants are explicitly marked ephemeral/dev-scoped to the current worktree and never silently promoted to packed grants.

### Per-Launch-Token WebSocket RPC

1. When granting a lease, the Host Daemon mints a cryptographically random `launchToken` bound to `(pageId, skill, leaseId)`.
2. The Skill VM opens `ws://<skill>.<pageId>.localhost:7777/__surface/rpc?token=<launchToken>`.
3. Every `host.*` RPC request includes `{ id, method, params }`.
4. The Host Daemon validates:
   - Active lease matches `launchToken`.
   - Requested `method` is declared in `surface.json` AND granted in `permissions.json` for the current `bundleSha256`.
   - Concrete `params` satisfy the grant's scope (e.g., canonicalized `realpath` inside allowed roots, no symlink escape, command in allowlist).
5. The Host Daemon records the decision (`allow` or `deny`, method, duration, sanitized target) in `audit/<pageId>.jsonl` before returning the result or `E_CAPABILITY_DENIED`.

---

## 7. Agent CLI (`baba`), Net Diffs & Optimistic Concurrency

The agent interacts with Baba Studio strictly through the `baba` CLI (backed by `src/cli/surf.ts` talking to the Host Daemon on `127.0.0.1:7777`).

### Pull-Based Per-Route Net Diffs

- The Host Daemon maintains a per-agent cursor keyed by `(pageId, route)`: `{ lastGen, lastView }`.
- **First read of a route** (or with `--full`): returns the full `ViewSnapshot` (`gen`, `route`, `facts`, `handles`, `links`).
- **Subsequent reads of the same route**: returns a compact **net diff** against `lastView` (changed/added/removed `facts`, changed `handles`, current `gen`). If nothing changed, returns `unchanged (gen N)`.
- This keeps agent context windows lean without relying on brittle push streams.

### `--gen N` Optimistic Concurrency

- Every mutating command carries `--gen N` — the generation the agent last observed.
- Before dispatching `act` to the leader, the daemon checks `currentGen === N`.
- If `currentGen !== N` (for instance, the person edited the state in their browser tab), the daemon does **not** execute the action. It returns **`409 Conflict`** along with the current `gen` and the net diff since `N`.
- The agent reads what the human did and decides whether to re-apply, adapt, or defer.

### `-e` Batching

- `baba -e "..." -e "..."` executes a sequence of read/act operations in a single CLI round-trip.
- Within a batch, each successful non-quiet `act` advances the batch's expected `gen` automatically from the starting `--gen N`.
- Execution stops immediately on the first `409` (stale conflict) or `422` (domain refusal), reporting completed steps plus the stopping error.

### Human-First Notices

- Any person-initiated open/close event since the agent's previous `baba` call is prepended to the next `baba` output (`notice: opened by person: <skill> (<pageId>)` / `closed by person: <skill> (<pageId>)`).
- `baba pages` / `baba /` lists active pages (including human-opened ones) alongside their runtime (`browser` | `headless` | `closed`) and `gen`.

---

## 8. Append-Only Audit Log & Self-Diagnostics

Every page maintains an append-only JSONL ledger at:

```text
~/.surface/audit/<pageId>.jsonl
```

### Recorded Event Schema

Every line is a self-contained JSON record with `ts`, `pageId`, `skill`, `actor` (`agent` | `person` | `system`), `kind`, and metrics:

- `view`: `route`, `gen`, `viewBytes`, `diffBytes`, `latencyMs`.
- `act`: `handle`, `genBefore`, `genAfter`, `status` (`200` | `422` | `409`), `quiet`, `reason` (on `422`), `latencyMs`.
- `syscall`: `capability` (`host.fs.read`, etc.), `target` (sanitized), `decision` (`allow` | `deny`), `latencyMs`.
- `page`: `from`, `to`, `reason` (`cli_wake` | `tab_open` | `tab_steal` | `tab_close` | `idle_evict`).

### Built-In Self-Diagnostics Analyzer

A pure analyzer in `src/core/` reads `audit/<pageId>.jsonl` and flags concrete health signals:

- **View bloat**: routes whose `viewBytes` exceed budget (causing agent context drag).
- **Refusal loops (`422`)**: repeated refusals on the same handle (indicates unclear handle schema, missing preconditions in `facts`, or misleading skill promptware).
- **Conflict churn (`409`)**: frequent agent/human races (indicates missing granularity or over-broad batching).
- **Slow paths**: `view`, `act`, or `syscall` latencies exceeding thresholds.
- **Capability friction**: repeated `deny` syscalls (indicates missing `surface.json` declaration or stale `bundleSha256` grant).

---

## 9. Runtime State Layout (`~/.surface/`)

All runtime state lives outside project repositories so git working trees stay clean. The root path defaults to `~/.surface` and is overridable via `SURFACE_HOME` (mandatory in tests: `SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0`).

```text
~/.surface/
├── daemon.json                              # Active daemon pid, port, version, local auth token
├── permissions.json                         # User-level capability grants pinned by bundleSha256
├── settings.json                            # User-level studio appearance & preferences
├── projects.json                            # Registered workspace projects
├── saves/
│   └── <pageId>.save.json                   # Atomic write-through checkpoints
└── audit/
    └── <pageId>.jsonl                       # Append-only audit & telemetry ledger
```

---

## 10. Black-Box Skill Testing (`story()`)

Skills are verified exclusively through their public contract using the `story()` harness:

- Boots the skill's `surface.ts` in V8/headless (`window.__SURFACE_HEADLESS = true`) against **mock `host.*` capability handlers**.
- Actors (`agent`, `person`) only call `view()`, `act()`, `dump()`, and `load()` — **internal skill state is never imported or inspected directly**.
- Verifies:
  1. Offered `handles` match valid state transitions (invalid actions return `422` and leave `gen` unchanged).
  2. Stale `--gen` returns `409`.
  3. `dump()` → fresh VM → `load()` reproduces identical `view()` output.
  4. Un-granted `host.*` calls are denied cleanly.

---

## 11. Repository & Hexagonal Layer Map

```text
src/
├── contracts/   # Layer 0: Pure types, protocol schemas, error codes, port interfaces (zero deps)
├── core/        # Layer 1: Pure domain logic, zero I/O (lease machine, policy/hash, net-diff, concurrency, diagnostics, story core)
├── daemon/      # Layer 2: Host Daemon server (127.0.0.1:7777), *.localhost router, launcher, bundler, fs/audit/perm adapters, HeadlessRuntime adapters (Lightpanda CDP + Worker fallback)
├── cli/         # Layer 3: Thin `baba` CLI adapter (args, -e batching, --gen, formatting)
└── client/      # Layer 3: Optional skill-side browser helper SDK (boot, host.* RPC client, follower bridge)
skills/          # Layer 4: Bundled skills (`babavoss`, `explorer`, `imagine`, `review`, `verification`)
spec/            # Layer 4: Fast unit/core specs + black-box story specs + E2E daemon specs
.agents/skills/  # Repo-local skill symlinks into `skills/`
```
