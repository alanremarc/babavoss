# From a personal browser to shared tools

A skill can carry agent knowledge, typed tools and human-facing babas. Voss exposes the same operation to the CLI and the browser, checks its authority and records the outcome. The [design](docs/DESIGN.md) describes the target.

## Migration boundaries

| Keep | Move into skills | Retire as each migration lands |
| --- | --- | --- |
| Home, HUD, URLs, history, pins and attention | Domain vocabulary, tool contracts, implementations and views | Go branches keyed by application name |
| Browser grants, isolated documents, project and worktree resolution | Selection, filtering and interpretation of source data | Parallel CLI and browser definitions of the same operation |
| React reader and workspace primitives, standalone HTML, local installation | Read-only observation inputs and descriptions | Hardcoded selection of a snapshot for each observer |

Voss retains credentials, authorization, scope resolution and invocation evidence. The source system retains work and revisions. The legacy session binary remains isolated for existing installations.

## Delivery sequence

| Phase | Exit criterion |
| --- | --- |
| 1 · Tool contract | One skill definition supplies typed input, output, documentation and operation names. Discovery reads versioned data without running skill code. |
| 2 · Invocation runtime | Authorized calls resolve one implementation and scope, validate both boundaries, run with limits and leave a private audit record. |
| 3 · Generated interfaces | CLI help, flags, JSON results and typed browser calls derive from the same contract. No browser is required for CLI use. |
| 4 · Promptware | The repository skill supplies Promptware's operations, presentation metadata and observer binding. The CLI, reader and pin refresh use the same tools across checkouts. |
| 5 · Diagnostics | A Diagnostics baba and CLI investigate shared evidence by operation, version and outcome, with separate grants and retention controls. |
| 6 · Remaining babas | Migrate Repository pulse and Deployment, then Asombro. Preserve read limits, encrypted revisions and stale-write checks. Remove each superseded host handler. |
| 7 · Optional supervision | Correlate invocations with managed processes, limits, lifecycle events and redacted diagnostics. Tools still own domain semantics and external jobs. |
| 8 · Optional MCP | Selected operations can be offered to compatible harnesses through another adapter to the same runtime. |

## Current delivery · phases 1–4

The [current player](docs/design/monorepo.md) implements synchronous, read-only tools. Phase 5 is next. The repository skill is the first consumer. One proof is a CLI lookup of a changed instruction in a linked worktree, followed by opening the same source in the reader and refreshing a pin. The worktree supplies data. The registered skill supplies code.

A second skill can supply a tool without a baba or a change to the Go binary. Invalid inputs, changed code, unauthorized callers and unavailable checkouts fail explicitly. The audit excludes document contents. No universal workflow, Surface protocol, process manager or harness integration is required for this milestone.
