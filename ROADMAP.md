# From a personal browser to shared tools

A skill can carry agent knowledge, typed tools and human-facing babas. Voss exposes the same operation to the CLI and the browser, checks its authority and records the outcome. The [design](docs/DESIGN.md) describes the target.

## Migration boundaries

| Keep | Move into skills | Retire as each migration lands |
| --- | --- | --- |
| Home, HUD, URLs, history, pins and attention | Domain vocabulary, tool contracts, implementations and views | Go branches keyed by application name |
| Browser grants, limits of a page, project and worktree resolution | Selection, filtering and interpretation of source data | Parallel CLI and browser definitions of the same operation |
| React reader and workspace primitives, standalone HTML, local installation | Read-only observation inputs and descriptions | Hardcoded selection of a snapshot for each observer |

Voss retains credentials, authorization, scope resolution and invocation evidence. The source system retains work and revisions. The legacy session binary remains isolated for existing installations.

## Delivery sequence

| Phase | Exit criterion |
| --- | --- |
| 1 · Tool contract | One skill definition supplies typed input, output, documentation and operation names. Discovery reads versioned data without running skill code. |
| 2 · Invocation runtime | Authorized calls resolve one implementation and scope, validate both boundaries, run with limits and leave a private audit record. |
| 3 · Generated interfaces | CLI help, flags, JSON results and typed browser calls derive from the same contract. No browser is required for CLI use. |
| 4 · Promptware | The repository skill supplies Promptware's operations, presentation metadata and observer binding. The CLI, reader and pin refresh use the same tools across checkouts. |
| 5 · Diagnostics | A Diagnostics baba and CLI investigate shared evidence from agent threads, notes and invocations, with separate grants and retention controls. |
| 6 · Remaining babas | Repository pulse with its workflow runs, then Asombro, work through tools of their own. Read limits, encrypted revisions and stale-write checks hold in the sources they use. Each superseded host handler is gone. |
| 7 · Optional supervision | Correlate invocations with managed processes, limits, lifecycle events and redacted diagnostics. Tools still own domain semantics and external jobs. |
| 8 · Optional MCP | Selected operations can be offered to compatible harnesses through another adapter to the same runtime. |

## Current delivery · phases 1–6

The [current player](docs/design/monorepo.md) serves three skill babas, Promptware, Diagnostics and the Design system. The CLI, reader and pin observer share Promptware tools across worktrees. Phase 6 ended with Repository pulse and Asombro outside the checkout: they proved the GitHub and sealed sources, which remain available to a skill.

Beyond the phases, one instance serves the [other devices](docs/design/installation.md#other-devices) of its person, and runs commands that another of their machines sends.

[Diagnostics](examples/diagnostics/SKILL.md) correlates a failure ID with its caller, operation, version and scope. The inspector and CLI share project history. Separate grants protect reads and retention changes. History defaults to 1,000 calls per scope, with no request or response bodies. It also gathers recurring failures from the agent threads in T3 Code, across harnesses, and the notes agents leave.

The next decision is whether a real workload warrants optional process supervision. A tool can still own an external job independently.
