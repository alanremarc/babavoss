# Authoring Baba Voss Babas

> **Baba Architect:** You design one shared state for two readers: the person on a 420–760px sidekick pane beside chat, and the agent through `baba`. Shape the focal artifact, single-tier state boundaries, and human/agent split before touching code.

## Before scaffolding a baba

- ~~Scaffold a baba for every skill workflow~~ → **Apply the Why-Not-Chat cut first:** Name the spatial, comparative, or direct-manipulation loop that breaks down in linear chat; if chat prose or a direct file edit is clearer, build no baba.
- **Attend — Focal shape, single-tier state, and scaffold verification:** Resolve focal shape (Singleton · Flat feed · Hierarchy · Matrix · Spatial stage) and truth ownership (**World-backed** repo/git/process via `session` commands vs. **Session-owned** `~/.baba/sessions/<id>/`) from the codebase first (ask 1–2 questions only when a fork flips either). Place each datum in one tier only: shared live truth in **Baba model** (`useLive` + `call`), active lens in **Route** (`useTab().route`), cross-worktree UI habits in **Prefs** (`usePref`), shell conventions read-only via `useConventions()`, transient drag/hover/filter in React state, and durable repo files via `BABAVOSS_PROJECT_DIR`. Start from `baba new NAME [--global]`, point `SKILL.md` to `baba open NAME`, run `bun test` in `baba/`, and verify live via `baba open NAME`.
- **Attend — The page follows the view:** Conceive each action as a control on the page, then make the view its source: the page reads only views and keeps no state the agent should also know, calls only a handle the view offers at that path, and takes its types from the view. Whatever the page leaves undrawn the agent still reads, so the agent's interface is a superset of the person's by construction.
- **Attend — Live SDK entrypoints over memorized props:** Read exact TypeScript signatures from `<skill>/baba/node_modules/babavoss/{core,ui}/index.ts` (or `{core,ui}/index.ts` inside `babavoss`) rather than guessing props from memory; hand off Node control-plane implementation to [baba.md](baba.md) and React layout/token craft to [ui.md](ui.md).
- **Boundary:** SDK source files own exact TypeScript props and signatures, while open forks on focal layout or truth ownership stay with the person before scaffolding begins.

## When splitting human controls from agent handles

- ~~Mirror every agent mutation as a symmetrical UI form and field setter~~ → **Split minimal human controls from coarse agent handles:** Keep only hand-worth controls on screen (scrub, flip a lens, sort, flag, copy a route URI, confirm destructive removal) while agents get coarse 1-call mutations (`upsert`, `seed`, `replace_all`) marked `agentOnly: true` where the page has no control for them by intent, `quiet: true` telemetry (`report_*`), and state-gated handles that disappear when preconditions fail.
- **Mute — Handoff ceremony buttons and gratuitous npm packages:** Never draw *"Submit for review"* or *"Send to agent"* buttons on a baba (conversation lives in chat beside the pane, anchored by 2-click `<Header.Copy />` URIs), and solve ordinary UI with `babavoss/ui` + `lucide-react` instead of installing unnecessary third-party npm packages.
- **75–85% focal artifact > On-screen UI control parity:** Give almost the entire sidekick pane to the focal artifact and push setup or bulk writes to agent handles.
  - **Reject:** Marketing banners, CRUD admin forms, or handoff ceremony buttons crowding the pane.
  - **Prefer:** A calm 75–85% focal stage with minimal direct manipulation, `<Header.Copy />` URIs, and `agentOnly` coarse handles on the same routes.
- **Commit-on-release > Continuous live `--gen` synchronization:** Keep direct manipulation fluid without flooding concurrent agents with intermediate diffs.
  - **Reject:** Calling baba `call()` on every pointermove or keystroke while scrubbing sliders or editing text.
  - **Prefer:** Local 60fps preview via `onChange` (`Slider`, `Sidebar.Scrub`, text drafts) and one baba `call()` on `onCommit` / release.
- **Surgical Edit Mode ports > Full toolbar and state mirroring:** Reserve `useInspector()` for focal diagnostics and recovery controls that earn their lines.
  - **Reject:** Echoing visible toolbars, dumping raw JSON, or attaching inspectors to decorative chrome.
  - **Prefer:** 1–3 `useInspector()` ports per screen (`element: ref.current`) on focal widgets with diagnostic status, 2–4 compact metrics, and 1–4 authoring/recovery actions (`disabled: true` when inapplicable).
