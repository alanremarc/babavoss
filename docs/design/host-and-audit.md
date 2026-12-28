[System design](../DESIGN.md)

# External resources and host calls

A session can span an entire content library. Several sessions can depend on one dialogue. The library remains authoritative for its contents, including changes made outside Voss.

## Three different records

| Record | Authority | Example |
| --- | --- | --- |
| Resource | External system | The current transcript and recording of dialogue D14 |
| Observation | A read of the resource at a point in time | D14 revision 1 contains “¿Me da…?” at 36 seconds |
| Decision | The session in which it was made | The person selected that excerpt for slot two |

The board can remember the reference, revision and evidence behind a decision without copying the entire library. A later observation may change whether the decision still applies. A session can also hold a proposal that has no external counterpart yet.

## Two sessions, one resource

| Event | Listening session | Vocabulary session | Library |
| --- | --- | --- | --- |
| Both read D14 | Selects the excerpt from revision 1 | Proposes an edit to revision 1 | Revision 1 |
| The edit is accepted by the library | Still records the original selection | Records the result of the edit | Revision 2 |
| The listening board observes the change | Compares the selected excerpt against revision 2 | Retains the result | Revision 2 |
| The excerpt has changed | Shows the change and offers replacement or confirmation | Unaffected | Revision 2 |

The listening baba defines which differences matter. A correction elsewhere in the transcript can leave the selected clip usable. A change to the opening phrase can invalidate the comparison. A search over the whole library can also go stale when a new source starts matching.

A file watch, resource notification or explicit refresh can trigger a new observation. A notification alone proves nothing about the new contents. Voss can refresh the [summary](hud-and-threads.md#what-a-baba-contributes) of an affected board even with the screen closed.

For example, D14 changes while the listening board is at generation 14. The HUD now points to the comparison. Opening it on a phone marks that version seen. The reason for attention remains until the teacher confirms revision 2 or replaces the selection. That action checks the observed revision and advances the board to generation 15. If D14 changed again, the comparison refreshes and the previous confirmation cannot apply to the newer recording.

## Where writes take effect

A session action can record intent for an agent to carry out. It can also invoke a host call when the domain supports a direct operation. In either case, two independent version checks can be involved.

| Check | What it protects |
| --- | --- |
| Expected session generation | The selection or proposal that the participant saw |
| Expected resource revision, when supported by the source | The external object to which the proposal applies |

Voss serializes writes to one session. It has no global lock on a resource. A conditional write at the source can reject an outdated proposal even after the session check succeeds. A source without conditional writes provides weaker guarantees. Reading just before writing leaves a race.

The SQLite transaction and an external effect have separate outcomes. A tool can create a lesson even if its response is lost or Voss fails before recording the result. An unknown outcome remains distinct from a confirmed failure. A source receipt, an idempotency key supported by the source, or a fresh observation can establish what happened. Replaying a session snapshot does not replay a host call.

## Host boundary

The function's access to the machine runs through Voss. Host capabilities are independent of whether the caller used the screen or the CLI.

| Capability | Scope |
| --- | --- |
| File read, write and watch | Declared paths relative to the session's working directory. Undeclared paths return `E_NOT_DECLARED`. |
| Process execution | A command with arguments, working directory and timeout, under the host account |
| Network request | A request to an external service under the host's network policy |

A local function with process execution can exercise the authority of the host account. Filesystem declarations constrain the file interface alone. A disabled capability returns `E_OFF`. Untrusted execution disables machine access. Remote access to the Voss API requires authentication and confers no additional host capabilities.

An optional outbound MCP client would let a baba observe resources and call tools exposed by another server. The server and its underlying system still determine authorization, revisions, notifications and write guarantees. This boundary is independent of exposing Voss sessions to agents over MCP.

## Audit

Voss associates reads, actions, refusals, host calls and execution failures with a session and generation. An action event records the operation, authenticated caller when known, before and after generations and outcome. A host call records its cause, declared label, outcome and timing. Missing labels appear as unnamed calls. Sensitive labels suppress arguments, paths and URL queries in the audit.

The audit distinguishes a submitted choice, an attempted external write and a confirmed result. A submission alone is never evidence that a lesson was published.
