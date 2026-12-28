[System design](../DESIGN.md)

# HUD and threads

**Where does my work need me?** The HUD organizes work by board across one Voss instance. T3 Code organizes conversations by thread. A board can need a decision while all its agents are idle. A busy thread can require nothing from the person.

## One row per board

The HUD lists the sessions the person can access across personal and project babas. A row identifies the board, the baba and the project when relevant. It can show several independent facts at once.

| Board | What the HUD shows | Where it opens |
| --- | --- | --- |
| A morning in Madrid | Review the replacement recording in slot two · transcript agent running | Compare the two recordings |
| First week of Spanish | Blocked on missing audio · already seen | Missing sources |
| Summer course | Ready to preview · changed since last visit | Course preview |
| Sketchbook | No outstanding request | Canvas |

The default destination is the board's main route. A reason for attention can point directly to a different route. The HUD can narrow the list to boards needing attention, unseen changes or linked activity. A board appears once even when several threads contribute to it. The launcher lists available babas separately from existing boards.

While a board is open, the HUD keeps the switcher and linked conversations within reach. Opening a conversation beside the screen preserves the current route and any local edit. The person can ask for help with the selection in front of them and keep working while the thread runs.

## What a baba contributes

A baba can expose a read-only `summary(state)` alongside its detailed views. The result describes the work in domain terms. Here the library has replaced the recording the teacher selected.

```json
{
  "detail": "Three clips selected for an A2 listening lesson",
  "attention": [
    {
      "key": "market-recording",
      "reason": "The selected recording changed. Compare revisions 1 and 2.",
      "route": "/clips/market/compare"
    }
  ]
}
```

A key identifies a condition within the board. The detail can describe progress, a blocker or readiness for review. Only entries in `attention` ask the person to intervene. An empty list means the baba reports no outstanding conditions. A baba without a summary still appears with its session title and address. Its attention status is unknown. The HUD has no knowledge of clip IDs, valid lesson structure or what resolves a conflict.

## What Voss and the harness contribute

| Signal | Source | When it changes |
| --- | --- | --- |
| Needs attention | The baba's current reasons | An action or observation introduces, changes or resolves a condition |
| Changed since last visit | Voss compares the current board with what the person last saw | A new generation or a material summary change arrives, or the person views that version |
| Linked activity | The harness reports activity for linked threads | A thread starts, waits, finishes or becomes unreachable |
| Availability | Voss knows whether the board and its summary can be loaded | A source, bundle or connection becomes unavailable or recovers |

The HUD records the generation and summary revision displayed when the person views a board. This clears the unseen indicator for that version while leaving outstanding conditions open. List reads and agent activity leave the record alone. An older device cannot move it backwards. A running thread can coexist with a blocked board. A disconnected harness means activity is unknown.

Voss serves the list from an index. Browsing it requires no screen, agent turn or invocation of every installed baba. Voss refreshes an entry after a commit or a known change to its inputs. Entries carry their last observation time and generation. A failed refresh preserves the last summary with a stale indication. A source change that Voss has yet to observe can remain invisible until refresh.

An external edit can change the summary at the same session generation. Voss advances the summary revision only when the projected content changes. A new observation timestamp alone has no effect. The HUD treats either version advancing as a change. Opening a route obtains a current view, so a resolved condition can disappear between the list and the board.

## Mobile access

A separate mobile client is a proposed second HUD for the same host. It authenticates to the selected Voss instance, lists accessible boards and opens the screen at the selected route. The host owns the sessions and the person's last-seen versions across devices. The phone needs no local copy of a project, executable baba or library credentials.

A teacher can inspect the changed recording on a phone, ask for alternatives and resume editing on a desktop. The same session ID and generation checks apply on both devices. A disconnected client marks cached information as stale. Offline mutation and merging independent session stores are outside this contract.

## T3 Code integration

An optional adapter connects a board to conversations. A thread link pairs a Voss host and stable session ID with a harness environment and thread ID. A thread can discuss several boards and several threads can contribute to one board.

| From | Interaction | Effect |
| --- | --- | --- |
| Thread | Open a board link | The HUD loads the addressed session and route |
| HUD | Link an existing thread | The adapter records the association after checking access to both sides |
| HUD | Inspect linked threads | The adapter shows accessible conversations and their reported activity beside the board |
| HUD | Reply to a thread | The harness receives the message in the chosen conversation |
| HUD | Start a thread | The harness receives a prompt and board address and returns the new thread ID for linking |

A message can also carry a route or a reference to a [submission](surfaces-and-protocol.md#optional-submission). A targeted request identifies its intended thread even when several are linked. The harness owns delivery, execution and conversation history. A link grants no access to either system.

Without the adapter, the board remains fully editable. A person or agent can still share its address in a thread. Board changes alone never start an agent.
