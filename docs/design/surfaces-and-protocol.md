[System design](../DESIGN.md)

# Surfaces and protocol

A person can open a board from the [HUD](hud-and-threads.md), follow a link from a conversation or launch a baba with new input. An agent can create or resume the same board through the CLI or HTTP. Each participant works against the latest committed state.

## Working together

```text
Person on screen                 Voss                     Agent in thread
      │                           │                              │
      ├─ arrange clips ──────────►│                              │
      ├─ write exercises ────────►│                              │
      │◄─ saved at gen 12 ────────┤◄─ read comparison ───────────┤
      │                           ├─ view at gen 12 ────────────►│
      ├─ replace clip 2, gen 12 ─►│                              │
      │◄─ saved at gen 13 ────────┤◄─ reorder, gen 12 ───────────┤
      │                           ├─ conflict, gen 13 ──────────►│
      │                           │◄─ add alternative, gen 13 ───┤
      │◄─ updated comparison ─────┤─ saved at gen 14 ───────────►│
```

The conflict leaves the person's selection in place. The agent can use the updated view to contribute an alternative alongside it. The teacher can keep editing throughout, even if the agent stops here.

A session link identifies a Voss host, session and optionally a route. The session ID is stable across renames. A short name is a convenient reference on that host. A link resolves to the current view, even when the thread contains an older description of it. Access is checked separately from addressing.

The HUD frames the screen with the current board, access to other boards and any linked threads. Opening a direct link bypasses the launcher. Different participants can keep different routes open on the same board.

## One view, two projections

For the same route, observations and permissions, the screen and text share the same facts, links and offered actions. Each can foreground different details. Moving from the composition to the source catalogue changes the route within the same session.

| Listening board | Screen | Agent text |
| --- | --- | --- |
| Selection | Ordered clips with playback controls | Source IDs, revisions, offsets and excerpts |
| Comparison | Matching highlights on two repeated phrases | Which slots repeat a phrase and which alternative fits |
| Exploration | Compare the market clips side by side | Follow a link to the matching sources |
| Change | Replace the second clip | Invoke `swap` with a slot, source and revision |
| Intent | Annotate an intentional repetition | Read the explanation alongside the repeated phrases |

Each action carries a name, description and parameter definitions. Both projections use the offered set. The baba flags a repeated opening and suggests an alternative. The teacher can keep the repetition to compare intonation. An invalid clip offset prevents playback and the baba refuses that edit.

## Screen

Voss serves the screen in a sandboxed frame. Its injected bridge is bound to the session. The screen has three operations.

| Operation | Result |
| --- | --- |
| `view(route)` | Current generation and view for the route |
| `act(action, payload, context)` | Accepted change, conflict or refusal. The request carries the route and the generation on which the interaction was based. |
| `subscribe(listener)` | View changes and a way to unsubscribe |

Playback, a drag in progress and unfinished typing can stay local. Dropping a clip into place or saving an exercise commits a shared change. A person can make any number of edits without a conversation or a final submit step.

An incoming view can update the rest of the board while a local edit is in progress. The edit retains the generation it began against. On conflict the screen preserves the proposed change alongside the current value for reconciliation. The screen has no direct access to Voss storage, machine credentials or host calls.

## Agent

The CLI and HTTP expose the same session operations. A read returns enough context to act, including parameter descriptions and links to deeper routes. A text part has a stable key. The formatter can place an action next to the relevant fact, but the view determines which actions exist.

The same exchange from the agent's side might look like this. The name `madrid` resolves to the board the teacher has open.

```text
$ voss madrid
A morning in Madrid · gen 12
Goal     Three different ways to make a request at A2.
Order    P12@4 → V23@1 → D07@2
Repeat   P12 and V23 both start with “¿Me pones…?”
Explore  /sources
Action   reorder  slots=<permutation>
Action   swap  slot=<number> source=<id> revision=<number>

$ voss madrid reorder slots=1,3,2 --gen 12
409 · gen 13 · The teacher replaced V23@1 with D14@1.
Order    P12@4 → D14@1 → D07@2
Option   V23@1 lets students compare tone with P12@4.
Action   suggest  slot=<number> source=<id> revision=<number>

$ voss madrid suggest slot=2 source=V23 revision=1 --gen 13
gen 14 · Added V23@1 as an alternative. D14@1 remains selected.
```

The versions after `@` belong to the library. Every generation belongs to the board. A suggestion identifies the exact recording. If that revision is unavailable the baba refuses the suggestion and exposes the current alternatives.

| Protocol operation | Semantics |
| --- | --- |
| Read | Returns a full view or a diff against a known generation on the same route. A missing or ambiguous baseline yields a full view. |
| Act | Checks the expected generation and invokes the [function contract](sessions-and-babas.md#function-contract). HTTP returns `200`, `409` or `422` for acceptance, a stale generation or a domain refusal respectively. |
| Wait | `voss wait madrid --since 13` returns immediately if the session has advanced, or waits for a later generation. Each caller carries its own position. |
| Subscribe | HTTP server-sent events (SSE) carry view changes. A refreshed observation can change a view at the same generation. Reconnecting clients can read the current view. |

## Optional submission

An ordinary edit is complete when it commits. Some requests also need a stable answer. For example, the teacher can send the exact sequence to a transcript agent while continuing to experiment on the board.

The listening baba offers `submit` for that request. It records the request, ordered clip references and revisions in the session. A reference to the answer identifies the session and submission generation. Later edits leave that answer intact. A replacement has a new generation. A missing historical answer is reported as unavailable.

A wait can return for any edit. The view identifies whether a submission occurred. Opening a board, seeing a change or closing a tab conveys no decision. The event records who acted when an identity is available. The choice of screen or CLI alone cannot establish human approval.

The [thread integration](hud-and-threads.md#t3-code-integration) can carry a reference to the answer into a selected conversation. Recording an answer, delivering a message and [changing an external resource](host-and-audit.md#where-writes-take-effect) have separate outcomes. A delivery failure leaves the answer readable.

An optional MCP adapter can expose the same reads and actions as the CLI and HTTP.
