---
name: surface
description: Operate Surface OS skills via `surf` and author sandboxed browser-runtime skills (both visual surfaces and headless scripts). Use when reading/acting on a live surface, handling human-opened tabs or `409`/`422` responses, or designing, implementing, packing, and testing a skill.
---

# Surface OS — Operating & Authoring Skills

A **surface** is a sandboxed web app shared by a person (in a real browser tab at `http://<skill>.<session>.localhost:7777/`) and an agent (through the `surf` CLI). Visual skills and headless skill scripts obey the **same contract**: `surface.json` + `surface.ts` (`window.__surface`), default-deny `host.*` RPC, and write-through `save.json`.

## Situation Gates — Read Only What Fits

| When you are… | Read |
| --- | --- |
| Operating an existing surface in a session | Stay here — **Operating Loop** below |
| Designing a new skill, choosing script-only vs. visual, or auditing `SKILL.md` quality | [references/authoring.md](./references/authoring.md) |
| Writing `surface.json`, `surface.ts`, `host.*` calls, `dist/` packing, or `story()` tests | [references/protocol.md](./references/protocol.md) |
| Building or reviewing `ui/` (React, Three.js, Canvas, vanilla, or any web stack) | [references/ui-discipline.md](./references/ui-discipline.md) |

---

## Operating Loop (`surf`)

1. **Discover & read first**
   - `surf ls` — inspect active skills in the session, their lease owner (`browser` | `headless` | `idle`), and current `gen`.
   - `surf <skill> /` (or a sub-route) — returns the full view on first read and a **pull-based per-route net diff** thereafter (pass `--full` to force a full snapshot).
2. **Respect human-first notices**
   - If the person opened or closed a skill from `http://localhost:7777/`, your next `surf` response opens with `opened by person: <skill>` (or `closed by person: <skill>`). Acknowledge and read that surface before acting elsewhere.
3. **Act with optimistic concurrency (`--gen N`)**
   - Only call handles explicitly offered in the latest `view`.
   - Always pass `--gen N` from your last read:
     ```bash
     surf <skill> act <handle> --gen <N> '<json-payload>'
     ```
   - Batch sequential steps with `-e` when they belong to one logical move; the batch advances `gen` per step and stops on the first `409` or `422`.
4. **Handle status codes cleanly**
   - **`409 Conflict`**: the human (or another caller) advanced `gen` since your read. Read the returned diff — **never blindly retry** and clobber the person's edit.
   - **`422 Refusal`**: a domain rule rejected the action (`gen` did not change). Read `reason`, inspect `facts` and offered `handles`, and adjust your approach.
   - **`E_CAPABILITY_DENIED`**: the skill lacks a granted `host.*` capability (or its `dist/` hash changed). Never work around it in the shell behind the surface's back — report the missing grant clearly.

## Non-Negotiable Rules

- **Never bypass the surface**: if a task belongs to a surface, read and mutate through `surf`, not by editing `~/.surface/sessions/<session>/<skill>.save.json` directly.
- **Never touch `~/.surface/` or port `7777` in tests**: isolate trials with `SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0`.
- **Keep `SKILL.md` for intent, `view()` for mechanics**: teach *when* and *why* in `SKILL.md`; let offered `handles` teach *how*.
