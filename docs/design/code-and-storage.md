[System design](../DESIGN.md)

# Code and storage

A skill packages domain knowledge with the boards that put it to use. The harness reads the skill. Voss loads executable babas. The browser receives the screen. These three readers have separate entrypoints.

## A skill with two babas

```text
curriculum/
├── SKILL.md
├── references/
│   └── listening.md
└── babas/
    ├── listening/
    │   ├── baba.js
    │   └── screen/
    │       └── index.html
    └── progression/
        ├── baba.js
        └── screen/
            ├── index.html
            └── assets/
```

| Reader | Input | Lifetime |
| --- | --- | --- |
| Agent | `SKILL.md` and selected references | Relevant turns in a thread |
| Voss | `babas/<baba>/baba.js` | On-demand invocations against a session |
| Browser | `babas/<baba>/screen/index.html` and its assets | An open screen |

A skill can contain only promptware. The HUD can launch an installed baba without opening a thread or interpreting the skill. Voss neither interprets skill instructions nor compiles source. The build boundary is executable JavaScript for the headless runtime and static browser files for the screen. No Voss npm dependency is required.

## Discovery and binding

Personal skills make boards available across projects. Project skills supply local boards. The HUD launcher and the agent can both select a bundle. In the example, `curriculum/listening` identifies the listening baba within the curriculum skill.

- **Discovery** resolves a logical name within a project or personal scope. A project match takes precedence for a new unqualified lookup in that project. An explicit scope identifies either source.
- **Creation** binds the session to the selected source, logical baba identity and state schema. The working directory gives host calls their context. The bundle hash identifies a particular build.
- **Reopening** resolves that binding again. A new shadowing package cannot silently substitute a different source. A missing bundle leaves the board identifiable and its state intact.

The logical identity survives a rebuild. A file path is a resolution result. A link identifies a session, so opening the same link from another project still reaches the same board.

## Execution

```text
       browser HUD       mobile HUD       voss CLI
              └────────── HTTP / SSE ────────┘
                              │
                    personal Voss daemon
                              │
                       session engine
                  ┌───────────┼───────────┐
            bundle lookup   QuickJS     SQLite
                               │
                          host calls
```

A static Go binary contains the CLI, daemon and HUD. One daemon owns the database for a data directory. A local command can start it on demand. A client addressing a remote host uses the bundles and state on that host.

The session engine coordinates invocations and isolates the JavaScript context of each active session. It can reuse a warm context, discard it on idle or replace it when the bundle changes. The executable has no dependency on a connected browser. The browser can reload its screen without initializing another board.

| Boundary | Code |
| --- | --- |
| Domain and ports | Session identity, generations, views, result types and interfaces in `host/internal/domain/` and `host/internal/ports/` |
| Application | Binding, invocation, serialization of actions and snapshots in `host/internal/app/` |
| Inbound adapters | CLI client and HTTP/SSE server in `host/internal/adapters/inbound/` |
| Outbound adapters | Bundle lookup, QuickJS, SQLite and host I/O in `host/internal/adapters/outbound/` |
| Composition | Binary wiring in `host/cmd/` |
| HUD | Browser contracts, core, adapters, UI and views in `hud/` |

## Durable records

Voss keeps its private state in SQLite. The store is independent of the installed skills and any project checkout.

| Record | Contents |
| --- | --- |
| Session | Stable ID, name, title, source, logical baba identity, working directory, schema, build hash, generation and JSON state |
| HUD index | Session ID, last successful summary, its revision, source generation, observation time and refresh status |
| Last seen | Person, session ID and last displayed generation and summary revision across devices |
| Thread link | Session ID, harness environment and thread ID when the integration is enabled |
| Snapshot | A prior generation's schema, hash and state |
| Event | A read, action, invocation or host call and its outcome |
| Journal entry | An observation about a session or baba, associated with the relevant build |

An accepted mutation writes the session, its event and any associated snapshot in one transaction. Schema compatibility is checked before invoking the baba on saved state. The ordered schema declaration identifies supported inputs and the current output shape. A successful migration preserves the prior state in a snapshot and advances the generation. A failed migration leaves the original record usable by a compatible build.

The [HUD index](hud-and-threads.md#what-voss-and-the-harness-contribute) is derived from sessions. A commit marks the previous summary out of date in the same transaction. Refresh runs separately, so a failed summary cannot undo an edit. A late refresh cannot replace a newer observation. Refreshing a summary, recording a visit or linking a thread leaves session state and `gen` unchanged.

An exported session carries its logical binding, schema, build hash, title, generation and state as JSON. Import resolves a compatible baba on the destination host. Access to referenced files and services depends on that host. The destination builds its own HUD entry. Last-seen versions, thread links, conversation history, credentials, machine authority and live subscriptions stay on the original host or harness.

View caches, open streams, playback position and active JavaScript contexts are disposable. A new invocation reconstructs a view from the durable record and the observations available to it.
