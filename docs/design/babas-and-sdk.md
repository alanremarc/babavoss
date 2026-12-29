[Baba Voss](../DESIGN.md) / Browser contract

# Babas, framing and the SDK

The smallest baba is a browser-ready `index.html`. A static report, a document reader and an editor used throughout the day share this entrypoint. The browser owns rendering and gestures. Voss supplies a stable address, navigation and access to authorized operations.

## Framing

```text
https://voss.localhost/atlas/editor?clip=42&at=12.5
└───── instance ─────┘ └─┬─┘ └─┬──┘ └─────┬──────┘
                       scope  baba       frame
```

The path selects an installation through the [registry](skills.md#names-and-scope). The baba defines the meaning of its query. Here `clip` identifies a library object and `at` is a time in seconds. Seeking can replace the current history entry. Opening another clip can add one. The copied URL works without a previous visit, agent thread or saved session.

| Kind of state | Owner | Example |
| --- | --- | --- |
| Addressable perspective | URL | Clip, playhead and timeline mode |
| Transient interaction | Document | Pointer capture, drag preview and unsaved typing |
| Private preference | Baba storage | Inspector width |
| Durable work | Resource owner | Saved cut and revision history |
| Ongoing operation | Tool or external service | Preview readiness and export progress |
| Personal navigation | [HUD](hud.md) | Open URLs, visits and pins |

A URL normally resolves against current data. A fixed revision is possible when the source retains it and the baba's vocabulary includes it. A large selection can reference a saved collection. Missing selections stay unresolved. An invalid filter cannot silently widen an edit. Opening a link or traversing history never commits a domain edit.

Only shareable framing belongs in the URL. A private notebook can expose the whole notebook as a destination while keeping individual notes, searches and drafts inside the unlocked document.

## Browser connection

Voss serves the selected document in a sandboxed iframe. Each document has a dedicated channel to the host. A browser-only application can omit the SDK. A connected application loads `/_/sdk.js` and waits for `voss.ready`. Only the active document can initiate host operations. The document stays loaded while its baba is [open](hud.md#switching).

| Existing interface | Contract |
| --- | --- |
| `voss.frame.current()` | Snapshot of decoded query fields. One value is a string, repeated values form an ordered list. |
| `voss.frame.update(patch, options)` | Merge fields, remove keys set to `null` and preserve omitted keys. `replace: true` replaces the current entry. |
| `voss.frame.subscribe(listener)` | Notify after effective navigation, including Back and Forward. Returns an unsubscribe function. |
| `voss.open(url)` | Navigate to an addressed view, including another baba. |
| `voss.hud.describe(description, frame)` | Associate a title and optional attention signals with the visit that produced them. Stale descriptions are ignored. |
| `voss.hud.dirty(value)` | Report unsaved edits. Closing the baba, locking or leaving the page then asks first. |
| `voss.storage.get/set` | Read and write private data scoped to the installed baba. |

The [current host bridge](monorepo.md#current-operation-boundary) exposes [typed tool bindings](tools.md#first-implementation-profile) alongside specific reads and writes. The browser receives a client binding. Tool implementations, native credentials and private files remain outside public assets.

## Composition

The editor can combine timeline reads, preview controls and export status. The monitor can use the same status operation on its own. Both can call operations from other installed skills when authorized.

A drag can update hundreds of local frames before one save. The save carries the expected source revision. If another client saved first, the source can report a conflict. The editor retains the local cut for comparison. Back changes the perspective. Reverting a saved cut is a separate domain operation.

A baba can support continuous human work with no agent present. An agent can perform the same domain operations with no browser present. The two clients share resource identities and tool semantics. Neither depends on a transcript of the other's gestures.
