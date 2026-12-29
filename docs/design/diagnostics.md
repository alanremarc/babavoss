[Baba Voss](../DESIGN.md) / Target design

# Audit and diagnostics

Voss records the calls it mediates. Diagnostics gives the person a baba for investigation and the agent tools for examining the same evidence. The audit covers Voss activity. Direct use of Git, FFmpeg or a remote API outside Voss is visible only through evidence those systems expose.

## What happened to preview p7?

| Time | Evidence | Interpretation |
| --- | --- | --- |
| 10:02:01 | Agent CLI call `i1` returned `p7`, starting | The tool accepted the request |
| 10:02:02 | Editor call `i2` returned the same `p7` | The editor reused the preview |
| 10:02:04 | Supervised process `s3` for `p7` exited with code 1 | The process failed after both calls returned |
| 10:02:05 | Status call `i3` returned `failed` with reason `unsupported_codec` | The tool identified a domain failure |

There are three successful calls, one failed preview and one process exit. Counting the calls as three successful renders would hide the failure. A tool that delegates execution elsewhere can supply the last observation without exposing a process record.

## Evidence model

| Record | Identity and contents |
| --- | --- |
| Invocation | Attempt ID, time, caller, interface, scope, tool name and installed version, duration, disposition and safe reason |
| Supervised process | Supervisor reference, originating invocation, lifecycle events, exit information and measured resource usage where available |
| Correlation | A safe domain reference such as `p7` linking independent calls and optional process evidence |
| Diagnostic detail | Bounded, redacted messages with source and time, subject to access and retention limits |

An invocation ID identifies an attempt. A domain ID identifies ongoing work. A supervision reference identifies one managed execution. Each can outlive the caller's tab or conversation. Missing results, dropped detail and gaps in observation remain distinguishable from success.

Raw arguments, results, environment variables, credentials, private drafts and unrestricted process output are outside the default record. Diagnostic access has its own grants. Permission to use a tool does not imply access to another caller's history. A link to an investigation carries a reference, never a credential or log dump.

## Feedback into a skill

The Diagnostics baba groups failures by operation and reason into problems. A problem has recovered when a later call of the same operation succeeded. Its detail compares versions. A framing can select a problem or a single invocation. The agent can inspect that evidence without reading the UI.

Repeated validation failures can expose an ambiguous parameter or a stale example in `SKILL.md`. Repeated exits on one codec can expose an implementation defect. A comparison across versions can reveal whether the failure rate changed, provided the sample and missing evidence are visible.

Tool fixes and instruction changes live in the skill's source history. The audit preserves which version produced each result. An observation never modifies the skill or replays a failed write. Retention duration, storage format and alert delivery remain implementation choices.

## Local implementation

Diagnostics is a separately approved skill. Its history includes the selected project and its worktrees. A personal installation has its own scope. The read and retention capabilities require distinct digest grants in addition to the package grant. Refresh reads a bounded snapshot and never replays an invocation. Inspection calls are audited too. The snapshot excludes the call currently reading it.

The default window holds the latest 1,000 records per scope. The retention tool accepts an integer from 100 through 2,000. Reducing the limit prunes older audit records immediately and leaves bookmarks, observations and sealed history intact. A started record with no final outcome is unconfirmed. A call its caller abandoned is `cancelled` and counts as neither success nor problem. The history contains no raw exception, request or response body.
