[← System Design (C1/C2)](../DESIGN.md)

# Host & Audit (C3 / C4)

Observed machine I/O (`fs`, `exec`, `net`), view-invalidating file watches, and SQLite audit/journal queries.

---

## 1. Synchronous Observed Host Pipeline

```text
Program (QuickJS VM) ──► window.__babavossHost.{fs,exec,net}({ label, ...params })
                           │
                           ├─ 1. Remote untrusted mode? ──► reject with E_OFF
                           ├─ 2. Check about.paths globs relative to session workdir (fs only)
                           ├─ 3. Match label against about.calls (or flag unnamed: 1)
                           ├─ 4. Execute synchronously as local user
                           └─ 5. Scrub sensitive fields & INSERT into babavoss.db `events`

CAPABILITY                    BEHAVIOR & SCOPE
────────────────────────────  ──────────────────────────────────────────────────────────────────
host.fs.read | write          Confined to about.paths globs under workdir; else E_NOT_DECLARED
host.fs.watch                 Re-evaluates view() on file change and pushes via SSE (gen stays)
host.exec                     Runs subprocess (command, args, cwd, timeoutMs) to completion
host.net                      Sends one HTTP request (url, method, headers, body)
Clock & Math.random()         Timestamps injected per turn; PRNG seeded once per VM boot & logged
```

- **Trust boundary:** Local programs run with the local user's authority, confined by `about.paths` and recorded in `babavoss.db`. `$BABAVOSS_UNTRUSTED=1` or a non-loopback `--host` disables `host.*` calls with `E_OFF` and requires Bearer auth.
- **Daemon environment:** `$BABAVOSS_REQUIRE_AUTH=1` requires Bearer auth on loopback too; `$BABAVOSS_TOKEN` sets the token (random per start when unset). `$BABAVOSS_MODE=service` marks login-service execution; `$BABAVOSS_NO_BROWSER=1` suppresses browser launch.

---

## 2. Named-Call Declarations & Scrubbing (`about.calls`)

```text
DECLARATION: { call: HostCallName, label: string, sensitive?: boolean }

CALL SITE                         EXECUTES?   RECORDED IN babavoss.db `events` AS
────────────────────────────────  ──────────  ──────────────────────────────────────────────────
Matches declared label            Yes         label + target
Matches label (sensitive: true)   Yes         label (args, paths, URL queries stripped)
Missing or undeclared label       Yes         unnamed: 1 + target
host.fs outside about.paths       No          failed with E_NOT_DECLARED
```

---

## 3. SQLite Audit & Friction Journal (`babavoss.db`)

```text
`events` TABLE
  indexed by (session_id, id), (skill, id), (workdir, id), (kind, id), (unnamed, id)
  • view   route, actor, gen, view_bytes, diff_bytes, latency_ms
  • act    action, actor, status (200 | 409 | 422), gen_before, gen_after, summary, latency_ms
  • call   call_name, label, unnamed, target, cause_actor, cause_op, outcome, latency_ms
  • vm     from_status, to_status (`idle` | `active` | `error`), reason, prng_seed

`journals` TABLE
  indexed by (skill, id), (workdir, id), (session_id, id)
  babavoss <sessionId|skill> journal "<text>"
    └──► inserts { ts, skill, workdir (nullable), session_id, gen, hash, after_event_id, text }
    └──► computed `stale = (hash != current_skill_hash)` when queried
```

- **Indexed querying:** The `/-/audit` HUD view and CLI filter across sessions, skills, workdirs, unnamed calls, and time windows via indexed SQLite queries.
- **Refs:** [code-and-storage.md](./code-and-storage.md) · [sessions-and-programs.md](./sessions-and-programs.md)
