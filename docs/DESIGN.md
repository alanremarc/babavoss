# Baba Studio (Baba VOSS) — Architecture & Design

Baba Studio is a minimalist **Page-First Browser-Runtime Skill OS**. It gives AI agents and humans a shared, stateful execution surface for every skill: a **single Host Daemon** (`127.0.0.1:7777`) serving a multi-route viewer studio, live-reloading skill bundles on source edits, enforcing human-only OS/network permission gating and audit logging, and routing agent CLI calls (`baba`) to concrete browser or headless **Pages** (`pageId`).

Design leads code. Every module, wire message, and file layout must match the invariants and vocabulary in this document.

> **Singleton Skill Revision (v0.3):** Each `(workspace, skill)` pair maps to **one deterministic singleton `pageId`** (`<skill>-<sha256(projectDir)[:8]>`). Human and agent always converge on the same live surface, addressed by bare skill name (`baba review /`, `baba review act ... --gen N`) or canonical `pageId`. Manual and automatic snapshots live under `snapshots/<pageId>/<snapshotId>.snapshot.json`, while `reset` and `restore` auto-snapshot current state first and advance `gen` strictly monotonically so stale agents always receive `409 Conflict`. Studio UI is rail-first with no separate Home dashboard: the 44px Activity Bar hosts the Workspace Home icon and reorderable UI skill icons with a gliding hover Sneak Peek + snapshot ContextMenu, the persistent top header hosts the Workspace/Worktree switcher dropdown, slice breadcrumbs, and right-side `Skills` / `Audit` / `Settings` icons, default `/` renders the `Skills` library, and the Daemon status widget lives inside `Settings`.

---

## 1. Core Thesis & Architectural Split

Traditional agent tooling forces a false choice between brittle headless scripts (invisible to humans) and heavyweight framework-coupled UIs (privileged, hard to sandbox, locked to one frontend stack).

Baba Studio splits the system across a strict kernel/user-space boundary:

| Plane | Component | Authority | Responsibility |
| --- | --- | --- | --- |
| **Kernel** | **Baba Studio Host** (`127.0.0.1:7777`, single static Go binary, `CGO_ENABLED=0`) | Full host OS access (brokered via policy) | Embedded Studio SPA (`//go:embed`, `/skills`, `/pages/<pageId>`, `/permissions`, `/audit`), `<skill>.<pageId>.localhost` routing with `frame-ancestors` CSP, conventional `SkillWatcher` (`SKILL.md`, `references/`, `dist/` live reload `dump → reload → load`), `PageRegistry` (`pageId`), auto-checkpoint `saves/<pageId>.save.json`, human-only capability gate + hash pinning, Host Capability RPC, append-only `audit/<pageId>.jsonl`, CLI net-diff state, `HeadlessRuntime` lifecycle. |
| **User Space** | **Page VM** (Real Browser Tab/Frame or Headless Lightpanda/QuickJS-NG) | **Zero ambient authority** (browser / WASM sandbox) | Runs a skill's split bundle (`dist/surface.js` + optional `dist/ui.js`). Holds live domain state, computes `view(route)`, validates & executes `act(handle, payload)`, serializes `dump()` / hydrates `load(snapshot)`, calls `host.*` only through granted RPC. |

### Pluggable `HeadlessRuntime` Port

When a `pageId` runs headless (or when an agent reads a closed checkpointed `pageId`), the daemon runs the Page VM behind a `HeadlessRuntime` port (`backend/internal/contracts/`):

1. **Lightpanda CDP adapter (optional default when installed)**: runs the skill in [Lightpanda](https://lightpanda.io/) (Zig + V8 headless browser) over Chrome DevTools Protocol (`Runtime.evaluate`, page navigation, console/error forwarding). Fast startup, tiny memory footprint, real V8 + DOM semantics.
2. **Embedded QuickJS-NG adapter (`fastschema/qjs` via `wazero`, pure Go, `CGO_ENABLED=0`)**: runs Phase 1 `dist/surface.js` inside an isolated WebAssembly JS sandbox (with browser globals stubbed and `window.__SURFACE_HEADLESS = true`, zero host/WASI/OS authority exposed to skill code). Requires zero external binaries and zero Node/Bun runtime.

Both adapters satisfy the identical `HeadlessRuntime` contract and execute the same Phase 1 boot path.

---

## 2. Origin Isolation & URL Topology (`*.localhost:7777`)

Baba Studio uses RFC 6761 `*.localhost` loopback resolution (native in Chromium, Firefox, Safari, and Lightpanda with zero `/etc/hosts` or DNS configuration).

| URL | Served Content | Purpose |
| --- | --- | --- |
| `http://localhost:7777/` (`/skills`, `/pages/<pageId>`, `/permissions`, `/audit`, `/settings`) | **Baba Studio Viewer** (rail-first SPA) | 44px Activity Bar with Workspace Home icon and reorderable UI skill icons (hover Sneak Peek + right-click Promptware/Snapshots/Reset menu), persistent top header (Workspace/Worktree switcher dropdown, slice breadcrumbs, right-side `Skills` / `Audit` / `Settings` icons), default `/` rendering the `Skills` library, Daemon status widget inside `Settings`, and cross-origin framed stage for active singleton pages. |
| `http://<skill>.<pageId>.localhost:7777/` | Skill's packed `dist/` (or live-rebuilt dev cache) | Serves the skill web app at **root `/`**. Full browser origin isolation per `pageId` with `Content-Security-Policy: frame-ancestors http://localhost:7777`. |
| `ws://<skill>.<pageId>.localhost:7777/__surface/rpc?token=<launchToken>` | **Host Capability & Page RPC** | Per-launch authenticated WebSocket carrying page handshakes, daemon→VM `view`/`act`/`dump`/`reload` calls, follower sync, and VM→daemon `host.*` capability syscalls. |

### Why Subdomain Origins Matter

- **Root-relative everything**: vendor libraries, ES modules, CSS, fonts, WASM binaries, Web Workers, and SPA routers all resolve cleanly at `/` with zero path-rewriting hacks.
- **True origin boundary**: browser `localStorage`, IndexedDB, caches, and cookies are isolated per `(session, skill)` — one skill cannot read another skill's origin storage or forge another skill's RPC token.
- **Decoupled skill builds**: skills own their own build (`scripts/build-skills.ts` for bundled skills, or any toolchain matching project preferences), compiling split `dist/surface.js` (Phase 1) and optional `dist/ui.js` (Phase 2). The Go host only serves, hashes, watches (`SKILL.md`, `references/`, `dist/`), and executes `dist/`.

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

1. **Phase 1 — Logic (`dist/surface.js`, unconditional; runs in Lightpanda, QuickJS-NG/`wazero`, and Real Browser)**:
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

2. **Phase 2 — Visual UI (`dist/ui.js`, browser-only)**:
   - Guarded strictly by `if (!window.__SURFACE_HEADLESS)` and loaded via `<script type="module" src="/ui.js"></script>` in `dist/index.html` (never imported from Phase 1 `surface.js`).
   - Mounts `ui/` (arbitrary vendor libraries, frameworks, WebGL/Three.js, Canvas, SVG, or vanilla DOM).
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
│(Lightpanda/QuickJS) │  drain+stop │   (Real Browser)    │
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

## 6. Audit-First Host Capability RPC & Optional Guardrails

Skill VMs run in a browser sandbox with **zero ambient host access**. All interaction with the local machine flows through explicit **Host Capability RPC** bounded by `surface.json` declarations, symlink containment, and append-only audit logging (`audit/<pageId>.jsonl`).

### Guardrail Modes (`settings.guardrails`)

Configured across the 3-layer settings hierarchy (`~/.surface/settings.json` → `.baba/settings.json` → `.baba/settings.local.json`):

- **`audit` (default)**: Declared capabilities execute within their manifest scopes and log every syscall to `audit/<pageId>.jsonl` without interrupting flow. Explicit local revocations (`revoked: true`) still block immediately.
- **`exec_net`**: Workspace filesystem capabilities (`host.fs.*`) run audit-first; `host.exec` and `host.net` require explicit SHA-256-pinned human grants.
- **`strict`**: All capabilities require explicit SHA-256-pinned human grants approved via Baba Studio (`baba permit`).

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

The agent interacts with Baba Studio strictly through the `baba` CLI (built from `backend/cmd/baba` + `backend/internal/cli`, talking to the Go Host Daemon on `127.0.0.1:7777`).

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

A pure analyzer in `backend/internal/core/` reads `audit/<pageId>.jsonl` and flags concrete health signals:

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
├── snapshots/
│   └── <pageId>/<snapshotId>.snapshot.json  # Manual & auto snapshots (auto capped at 20; manual preserved)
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
backend/
├── cmd/baba/                     # Static Go binary entrypoint (CGO_ENABLED=0)
└── internal/
    ├── contracts/                # Layer 0: Go protocol schemas, error codes, port interfaces
    ├── core/                     # Layer 1: Pure Go domain logic (lease machine, policy/hash, net-diff, concurrency, diagnostics)
    ├── salience/                 # Layer 1: Salience GFM 5-level microscope parser, analyzer, promptware workspace scanner
    ├── adapters/
    │   ├── stores/               # Layer 2: ~/.surface & 3-layer .baba/ file adapters, skill discovery, dist/ SHA-256 hasher
    │   ├── capabilities/         # Layer 2: Default-deny host.* capability executors & symlink-safe policy enforcement
    │   ├── headless/             # Layer 2: HeadlessRuntime adapters (Lightpanda CDP + QuickJS-NG via wazero)
    │   ├── watcher/              # Layer 2: Conventional fsnotify SkillWatcher (SKILL.md, references/, dist/)
    │   ├── service/              # Layer 2: OS user-service adapters (systemd --user / launchd)
    │   └── fspicker/             # Layer 2: Git repo/worktree discovery, folder browser, OS picker wrapper
    ├── daemon/                   # Layer 2: Host Daemon HTTP/WS/SSE server (127.0.0.1:7777, *.localhost router)
    │   └── studioembed/          # Layer 2: //go:embed pre-built Studio UI assets & HTML bootstrapper
    └── cli/                      # Layer 3: Thin `baba` CLI parser, commands, and formatting
frontend/                         # Layer 3: React + Tailwind v4 Baba Studio SPA (built into backend/internal/daemon/studioembed/assets/)
└── skills/salience/              # Frontend Salience 5-level zoom grammar & view types
sdk/
├── contracts/                    # Layer 0 (TS SDK): Protocol & manifest types for skills & browser client
├── core/                         # Layer 1 (TS SDK): `story()` black-box test harness, net-diff & policy helpers
├── client/                       # Layer 3 (TS SDK): Browser helper SDK (boot, host.* RPC client, follower bridge)
└── ui/                           # Layer 3 (TS SDK): Opt-in Tailwind v4 + shadcn UI kit (`babavoss/ui`)
scripts/                          # Studio embed & split skill dist builders (`build-studio.ts`, `build-skills.ts`), and the artifact builder (`build-artifact.ts`)
skills/                           # Layer 4: Bundled skills (`babavoss`, `explorer`, `imagine`, `review`, `verification`)
site/                             # Public landing site (`babavoss.org`)
docs/                             # Architecture and protocol design documentation (`DESIGN.md`)
tests/                            # Layer 4: TS SDK, story(), frontend zoom, and black-box ./dist/baba E2E specs
.agents/skills/                   # Repo-local skill symlinks into `skills/`
```

---

## 12. Artifact Adapter (`baba mcp`)

A page can also open as a [Claude artifact](https://support.claude.com/en/articles/18516354-install-an-artifact-as-an-app.md). The adapter is additive: the Host Daemon still holds the page, its state, files, git and audit log, and Studio and the CLI are unchanged. An artifact is one more place to see and use the same page.

```text
artifact (skill's ui.js + artifact bridge)
   │ claude.use("mcp").callTool("host:babavoss", …)
   ▼
Claude app ── stdio ──▶ baba mcp ── /__api/person/* ──▶ Host Daemon ──▶ Page VM (leader)
```

An artifact can't call or frame `localhost`, so tool calls replace the page's WebSocket. Four parts do it:

| Part | Where | Role |
| --- | --- | --- |
| Person endpoints | `backend/internal/daemon/person_api.go` | `POST /__api/person/{view,act,wait}`: what a follower tab does, over HTTP. |
| MCP server | `backend/internal/cli/mcp.go` | `baba mcp --project <dir>`: `page_view`, `page_act` and `page_wait` over stdio, fixed to one project. |
| Page bridge | `sdk/client/artifact.ts`, `artifact-boot.ts`, `scripts/build-artifact.ts` | Supplies `window.__surfaceBridge`, so a skill's packed `ui.js` runs unmodified. |
| Relay | `sdk/client/artifact-relay.ts` | Lets a view without local servers use the installed app window's. |

### Relay

Claude gives `host:` servers to an artifact installed as an app, but not to the same artifact in a project's custom view. The two views share the artifact's own database (`db`), so the app window answers for the other one:

```text
custom view ── call document ──▶ artifact db ──▶ installed app window ── host:babavoss ──▶ baba mcp
     ▲                                                  │
     └──────────────── answer document ◀────────────────┘
```

The bridge is the same in both views; only its `call` differs. A view turns to the relay when Claude reports no local server and it isn't the app window itself.

- **Owner only.** The build declares `relay` readable and writable by the artifact's owner alone. The owner's own Claude sessions can write there too, so, as with `via: "mcp"`, a relayed act is claimed, not proven, to be the person's.
- **Three tools, one page.** The app window runs only `page_view`, `page_act` and `page_wait`, and replaces the asked `pageId` with its own.
- **An act runs once.** App windows claim an act before running it, so two open windows don't repeat it. A view that gives up withdraws its call, and a call past its deadline is ignored.
- **Page content passes through Claude's servers** while a call is open. Both documents are deleted once it ends. Answers over 60 KB travel compressed; one that still doesn't fit in a document is refused.
- **The app window must stay open.** A round trip took about 0.65 to 0.75 s in the Claude app. A hidden view stops waiting for changes and catches up when shown.

### Rules

- **The artifact is a person, not an agent.** Its acts carry no `--gen`, are audited as `actor: "person"` with `via: "mcp"`, and never move the agent's diff cursors or drain its notices. An agent keeps using the CLI. The MCP server can't tell who calls it, so `via` marks these acts as claimed, not proven, to be the person's.
- **One Page VM.** `surface.js` is left out of the artifact. Its logic and `host.*` calls run in the leader the daemon holds, so guardrails apply as usual. The artifact itself has no `host.*` access.
- **Waiting stands in for push.** A page can't be pushed to through MCP, so it keeps one `page_wait` open. The wait returns when the page moves past `(gen, seq)`; `seq` also counts quiet acts, which don't advance `gen`.
- **`page_act` is declared as a write.** The Claude app may ask the person to confirm it. It is never labelled read-only to avoid that.

### Limits

- `host:` servers work only inside the Claude app, on the computer running `baba mcp`, and only for the artifact's owner.
- Not every place in the Claude app gives a page local servers: a page pinned in a Claude project doesn't get them ([reported](https://github.com/anthropics/claude-code/issues/114162)). There the page uses the relay, and offers to install or open the app when nothing answers. The installed app asks for no computer access of its own.
- An artifact shows one skill's page. Studio (rail, settings, audit) stays local.
- Reaching the page with no app window open needs a remote connector: the same three tools over HTTPS, with sign-in, behind a tunnel. The page changes only in its server name. This is not built.

### Setup

1. Add `baba` to Claude desktop's local MCP servers under the name `babavoss`, with the arguments `mcp --project <dir>`.
2. Run `bun scripts/build-artifact.ts <skill>`, create an artifact from the printed folder, and declare the printed capabilities.
