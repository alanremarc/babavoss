[Baba Voss](../DESIGN.md) / Target design

# Execution and authority

**Voss owns the invocation. The tool owns its effects.** A call can finish in milliseconds and leave a preview running for hours. Both lifetimes have their own identities and outcomes.

## Authority

Three decisions apply independently.

| Decision | What it establishes |
| --- | --- |
| Browser or client access | Which client may communicate with this Voss instance |
| Trust in installed code | Which implementation may execute and with what operating-system privileges |
| Invocation grant | Which caller may use which operation, on which resources, in which scope |

The host obtains caller identity from the authenticated connection and, for a baba, its active document channel. A tool argument, URL or model-generated claim cannot establish that identity. An agent and a person can share an owner and still have different grants. A browser grant alone supplies no evidence that a human made a particular gesture.

The host checks the resolved installation, requested operation and target. A baba that uses another skill's tool has an explicit binding to that tool. An authorized preview of clip 42 gives no general shell access to the page. A changed implementation is subject to trust evaluation before it runs.

Input validation constrains a call. It cannot contain arbitrary native code running with the user's privileges. A trusted local implementation can exercise its operating-system access. Stronger restrictions depend on an execution environment that enforces them. The choice of isolation mechanism remains open.

## Invocation lifetime

```text
received ──→ resolved and checked ──→ dispatched ──→ returned
    │                   │                 ├──────→ failed
    └───────────────────┴──→ rejected     └──────→ outcome unknown
```

Voss records the attempt, binds it to a code version, validates input and invokes the implementation. A returned result is checked against the declared output. An invalid result after a write is a failed invocation with a potentially successful write.

A timeout or disconnected client ends the wait. Only confirmation from the tool or source establishes whether work stopped. An explicit stop is a separate authorized invocation. [Diagnostics](diagnostics.md) correlates these events.

## Process lifetime

A tool can finish its work inline, contact an existing service or request optional supervision. The same [tool contract](tools.md) covers each case.

| Execution | Owner of the running work | Evidence available to Voss |
| --- | --- | --- |
| Inline operation | Tool during the invocation | Call outcome and duration |
| External job or service | Tool or external system | Call outcome, returned reference and subsequent reports |
| Supervised process | Tool defines purpose and policy. Voss manages the requested process lifetime. | Start, exit, stop, measured usage and permitted diagnostics |

For a supervised preview, Voss can launch a permitted executable, apply supported limits, track its lifetime and clean up on an agreed condition. The media tool determines whether two requests share a preview, what counts as ready and when stopping is appropriate. A process ID is an implementation detail. Clients address `p7`.

```text
ensure(42)    → p7 starting       invocation finished
status(p7)    → p7 ready          playback available
close editor  →                   no stop requested
stop(p7)      → stopping          shutdown requested
process exit  → stopped           termination observed
```

A process may exit unexpectedly, or its supervisor may lose contact. An absent observation leaves the process state unknown until reconciled. A restarted host cannot infer successful completion from a missing process, or safely identify it by a recycled OS process ID. Restart and recovery semantics belong to the tool and the selected supervisor.

A preview URL refers to the source clip. A new preview can serve the same framing after an old process disappears. An export receipt, by contrast, can refer to one particular job in the source system.
