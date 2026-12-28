[System design](../DESIGN.md)

# Sessions and babas

A baba gives a board its behavior. Voss supplies the state for each invocation and saves accepted changes. One baba can serve many independent sessions. One session can span many resources.

## The two entrypoints

| Entrypoint | Runs in | Responsibility |
| --- | --- | --- |
| `baba.js` | Voss, on demand | Initializes state, projects views and a summary, validates actions and computes changes |
| `screen/index.html` | A browser, on opening the board | Renders a view and turns direct manipulation into actions |

The function runs with zero connected screens. The screen can be a single page or a built web application with its own assets. Neither entrypoint imports the other. The [screen bridge](surfaces-and-protocol.md#screen) is their only connection.

## Function contract

The following signatures describe the data exchanged at the function boundary. The baba defines the shapes of its input, state, facts and action payloads. Values crossing the boundary are JSON.

```text
init(input)                     → state
migrate(schema, state)          → state                                for older schemas
view(state, route)              → { route, title, facts, actions, links }
summary(state)                  → { detail, attention }               optional
act(state, action, payload)     → accepted { state, route? }
                                | refused  { reason }
text(view)                      → keyed text parts                     optional
```

- **Load.** Voss reads the baba's identity, description, supported schemas and host declarations. Loading the code performs no I/O and draws no randomness.
- **Initialize.** A new session receives the input prepared for this board. Initialization can be as small as binding the board to a draft ID. Opening the link again resumes the existing state.
- **Project.** A view contains the facts relevant to the route, the actions currently available and links to further detail. A projection leaves session state and external resources unchanged. Read-only host observations can affect the facts it shows.
- **Summarize.** The optional [HUD summary](hud-and-threads.md#what-a-baba-contributes) projects the whole board using the same read-only observations as a view. It runs without a screen or thread. A change to an observation can affect both projections independently of an action.
- **Act.** Voss supplies the current state to the function. The baba validates the named action and its inputs against that state. Acceptance returns the complete next state. Refusal reports all known validation gaps together. There is no client operation that overwrites arbitrary state.
- **Format.** Optional text parts arrange facts and action references for an agent. Voss can render the view directly when the baba provides no formatter.

Voss can discard every JavaScript object between calls. A fresh invocation with the same code, state, route and external observations produces the same view. A warm JavaScript context is an execution optimization.

## Session state

In the listening session, the library owns the audio. The board owns the sequence and the teaching intent. This example shows the selection at generation 13.

```json
{
  "goal": "Three different ways to make a request",
  "level": "A2",
  "clips": [
    { "source": "P12", "revision": 4, "startSeconds": 198 },
    { "source": "D14", "revision": 1, "startSeconds": 36 },
    { "source": "D07", "revision": 2, "startSeconds": 52 }
  ],
  "submission": null
}
```

The order of the array is the proposed order of the lesson. The baba derives which expressions repeat and which alternatives fit. The browser owns transient details such as playback position and an open menu. A linked thread retains its conversation. Everything needed to resume editing is available through the board and its resources.

A baba can also own the complete work, such as a sketch created on a blank canvas. Both cases use the same state contract.

## One change

```text
request(session, route, action, payload, expected gen)
    │
    ├─ stale generation ────────────────────► 409 · current view or changes
    ├─ unavailable action or invalid input ─► 422 · reasons
    ├─ execution or storage failure ─────────► error
    └─ accepted
         └─ commit state, gen + 1 and event together
              ├─ acknowledge the caller
              └─ notify subscribers and waiters
```

Voss serializes mutations per session. A stale request stops before the action runs. A refusal or failed commit preserves the last durable state and generation. A failed delivery after commit leaves the accepted change visible on the next read. The transaction covers [Voss records](code-and-storage.md#durable-records) only.

For example, the person swaps clip two at generation 12 while an agent proposes a different order at generation 12. If the swap commits first, the agent receives generation 13 and the changed selection. No reorder has been applied to the new sequence.

## Lifetime

| Event | Effect |
| --- | --- |
| Create | Voss resolves a baba, initializes the board and returns its address after persistence succeeds. |
| Read, open or act | Voss resolves the binding, loads compatible state and invokes the function as needed. |
| Last screen disconnects | The board remains in the HUD. Its summary can change and agents can continue to read and act. |
| Thread ends or becomes unavailable | The board remains editable at its existing address. |
| Idle, shutdown or code reload | Voss can discard the execution context and any in-memory view cache. |
| Missing code, unsupported schema or failed migration | The session reports the load error and retains its saved state for recovery. |
| Close and reopen | Closing a board hides it from active lists. It remains discoverable among closed boards. Opening its address brings it back. |
| Fork | A new address starts from a copy of the selected state. External references still identify the same resources. Thread links and last-seen versions stay with the original. |
| Reset or undo | The replacement state commits at a higher generation. External effects remain in place. |
| Delete | The board leaves discovery and releases its name. Restoring a retained board preserves its ID even if the name has been reused. |

A [submission](surfaces-and-protocol.md#optional-submission) is optional. It leaves the board open for further work. Copying or restoring an answer creates no new submission event.
