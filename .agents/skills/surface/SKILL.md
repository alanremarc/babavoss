---
name: surface
description: Operate BabaShell pages via `baba` and author sandboxed browser-runtime skills (visual surfaces and headless scripts). Use when reading/acting on a live pageId, handling human-opened tabs or `409`/`422` responses, or designing, implementing, live-reloading, packing, and testing a skill.
---

# BabaShell — Operating & Authoring Skills

A **baba** is a sandboxed web app running inside a concrete browser or headless **Page** (`pageId`) at `http://<skill>.<pageId>.localhost:7777/`, framed inside the multi-route **BabaShell** viewer (`http://localhost:7777/`). Visual skills and headless scripts obey the **same contract**: `surface.json` + `surface.ts` (`window.__surface`), default-deny `host.*` RPC gated at BabaShell level, and auto-checkpointed `saves/<pageId>.save.json`.

## Situation Gates — Read Only What Fits

| When you are… | Read |
| --- | --- |
| Operating an existing page via `baba` | Stay here — **Operating Loop** below |
| Designing a new skill, choosing script-only vs. visual, or auditing `SKILL.md` quality | [references/authoring.md](./references/authoring.md) |
| Writing `surface.json`, `surface.ts`, `host.*` calls, `dist/` packing, or `story()` tests | [references/protocol.md](./references/protocol.md) |
| Building a UI with the default Baba Voss kit (Tailwind v4, shadcn, 2-layer layouts, OKLCH tokens) | [references/ui-kit.md](./references/ui-kit.md) |
| Enforcing UI-follows-View discipline or using a custom vendor UI stack (Three.js, Canvas, Svelte) | [references/ui-discipline.md](./references/ui-discipline.md) |

---

## Operating Loop (`baba`)

1. **Discover pages first (no magic session IDs)**
   - `baba pages` (or `baba pages --all` to include closed saved checkpoints) — lists live `pageId`s with their skill, runtime (`browser` | `headless` | `closed`), `gen`, and URL.
   - `baba open <skill> [--headless] [--id <pageId>]` — opens a fresh page or resumes a saved `pageId`.
   - `baba <pageId> /` (or a sub-route) — returns the full view on first read and a **pull-based per-route net diff** thereafter (`--full` forces full snapshot).
2. **Respect human-first notices**
   - When the person opens, closes, or reloads a page in BabaShell, your next `baba` response opens with `notice: opened by person: <skill> (<pageId>)` (or `closed by person` / `reloaded`). Attach to that `pageId` rather than spawning duplicates.
3. **Act with optimistic concurrency (`--gen N`)**
   - Only call handles explicitly offered in the latest `view`.
   - Always pass `--gen N` from your last read:
     ```bash
     baba <pageId> act <handle> --gen <N> '<json-payload>'
     ```
   - Batch sequential steps with `-e "<pageId> ..."` when they belong to one logical move; the batch advances `gen` per step and stops on the first `409` or `422`.
4. **Live-reload after editing a baba's code**
   - BabaShell watches active skill directories and automatically runs `dump → rebuild → reload → load` on edits (or trigger explicitly with `baba reload <pageId>`).
5. **Handle status codes cleanly**
   - **`409 Conflict`**: the human (or another caller) advanced `gen` since your read. Read the returned diff — **never blindly retry** and clobber the person's edit.
   - **`422 Refusal`**: a domain rule rejected the action (`gen` did not change). Read `reason`, inspect `facts` and offered `handles`, and adjust your approach.
   - **`E_CAPABILITY_DENIED`**: the skill lacks a granted `host.*` capability (or its bundle hash changed). BabaShell surfaces a live pending approval card on `/permissions` — never work around it in the shell behind the surface's back.

## Non-Negotiable Rules

- **Never bypass the surface**: read and mutate through `baba <pageId>`, not by editing `~/.surface/saves/<pageId>.save.json` directly.
- **Never touch `~/.surface/` or port `7777` in tests**: isolate trials with `SURFACE_HOME=$(mktemp -d) SURFACE_PORT=0`.
- **Keep `SKILL.md` for intent, `view()` for mechanics**: teach *when* and *why* in `SKILL.md`; let offered `handles` teach *how*.
