---
name: babavoss
description: >-
  Use to operate a Baba Voss session, or to author and evolve a stateful skill (program + optional
  screen). Covers installing `babavoss`, opening the HUD, `--since` diffs, `--gen` CAS (`409` /
  `422`), and audit/journal evolution. Not for work that plain chat and file edits cover.
---

# Baba Voss Skill

**Baba Voss** (`babavoss`) hosts durable **sessions** of a skill's **program** in SQLite for a person (browser **screen** in the **HUD**) and 1..N coding agents (CLI / HTTP).

---

## 1. Install & CLI Surface

```text
INSTALL (when `command -v babavoss` is empty)
  Interactive     curl -fsSL https://babavoss.org/install.sh | sh
  Unattended      curl -fsSL https://babavoss.org/install.sh | sh -s -- --no-service
                  (ephemeral daemon; share http://127.0.0.1:7777/-/settings for login auto-start)

DISCOVER & START
  babavoss                                       daemon status, workdir sessions, available skills
  babavoss list [--all]                          workdir sessions; --all lists every workdir
  babavoss skills                                compiled skills available here
  babavoss new <skill> [--name <n>]              create session; prints name and browser URL
  babavoss open [name]                           open HUD or session in browser (share URL)

READ, ACT & WAIT (remote target: `https://<host>/<name>` or `--host <url>`)
  babavoss <name> [route]                        read full view and current gen
  babavoss <name> [route] --since N              read stateless diff since gen N (full if evicted)
  babavoss <name> [route] <action> k=v --gen N   CAS mutation at gen N (0=ok, 2=422, 3=409)
  babavoss -e "<name> …" -e "<name> …" --gen N   sequential batch; stops on first 422 refusal
  babavoss wait <name> --since N                 block until gen > N or watched file refreshes view

HISTORY, PORTABILITY & OPS
  babavoss snapshots <name> | undo <name> [gen]  inspect or restore automatic rollback snapshots
  babavoss fork <name> [gen] | rename <n> <new>  clone live/snapshot state, or rename session
  babavoss reset | reload | close | rm <name>    clear state, reboot VM, put away, or delete
  babavoss restore <name>                        bring a deleted session back (within 7 days)
  babavoss export <name> | import [file|-]       serialize or restore session as portable JSON
  babavoss <name|skill> journal "<text>"         log agent friction note against current hash
  babavoss audit [--session <s>] [--unnamed]     query SQLite view, act, host-call, and vm events
  babavoss types | update                        emit babavoss.d.ts; self-update binary + daemon
```

---

## 2. Session Operating Rules

```text
CONDITION                        REQUIRED ACTION
───────────────────────────────  ──────────────────────────────────────────────────────────────────
Before creating a session        Check `babavoss list --all` for an existing session on the topic
Bare skill name (`babavoss foo`) Invalid on read/act; address `<name>` or `<sessionId>`
Reading & acting across turns    Read first; pass last read gen to `--since N` and `--gen N`
`409` conflict (exit code `3`)   Read returned diff; re-evaluate intent before retrying at new gen
`422` refusal  (exit code `2`)   Refused step unchanged (prior -e steps kept); fix all `reason` gaps
`status: error`                  State untouched; report cause (never `reset`/`rm` unasked)
`E_NOT_DECLARED` or `E_OFF`      Report blocked capability; never bypass via shell or DB edits
`rename`, `reset`, or `rm`       Run only when the person explicitly asks
Misleading view or user fix      Log one line: `babavoss <name> journal "expected X, got Y, did Z"`
```

---

## 3. Authoring & Evolving a Skill

```text
1. Emit standalone types   babavoss types > babavoss.d.ts   (zero npm SDK dependency)
2. Build pure program      program.ts + program.spec.ts     (headless state machine first)
3. Add optional screen     ui/ -> screen/index.html         (any stack, window.__babavossScreen)
4. Compile to dist         $BABAVOSS_DIST/<skill>/          (~/.babavoss/dist/<skill>/)
5. Test in isolated host   BABAVOSS_DATA=$(mktemp -d) BABAVOSS_PORT=0   (never touch :7777)
```

References:
- [Authoring](./references/authoring.md) — workflow, view parity, multi-gap `422` refusals, diff keys, state rules
- [Protocol](./references/protocol.md) — `<skill>/` & `$BABAVOSS_DIST` layout, `SKILL.md`, `program.ts`, `host.*`, build & spec
- [UI Discipline](./references/ui-discipline.md) — screen rules, `<iframe sandbox="allow-scripts">` limits, `0px` shift rules
- [Evolving](./references/evolving.md) — fixing `program.ts` from SQLite `audit` and `journal` evidence
