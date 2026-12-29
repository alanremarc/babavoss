[System design](../DESIGN.md)

# Resources and the host

A framing can span a whole content library or focus on a single paragraph. The library stores both the work and the information needed to coordinate changes. A different baba, a colleague and an agent using the library's API can all encounter the same draft.

## Where a change lives

| Interaction | Owner | Effect of reopening the URL |
| --- | --- | --- |
| Focus the education collection | URL | Restores that scope |
| Drag a chart handle | Browser | An unfinished gesture disappears |
| Prefer a compact chart | Private SDK storage | The person's preference can apply across visits |
| Edit a headline | Library draft | The editor reads the saved draft |
| Record a decision to publish | Editorial record | Other authorized tools can read the decision |
| Publish an article | Publishing service | The service reports the publication outcome |

A local file can play the same role as a library draft. Even a blank canvas can produce an ordinary drawing file with its own address. A baba can keep an unsaved recovery copy in private storage. A link to the drawing conveys only what its source can supply.

Voss can retain personal browser data independently of the work. Clearing a pin, closing a tab or removing a baba leaves the referenced resources intact. Clearing private storage can remove preferences and local recovery copies.

## Concurrent work

An observation describes a resource at a point in time. Where the source provides a revision, an edit can name the revision on which it depends.

| Step | Editor in a baba | Agent using a library tool | Library |
| --- | --- | --- | --- |
| 1 | Reads article 12 and starts rewriting its headline | Reads the same article | Revision 7 |
| 2 | Keeps typing | Saves a corrected attribution against revision 7 | Revision 8 |
| 3 | Attempts to save against revision 7 | Continues elsewhere | Rejects the stale write |
| 4 | Compares the local draft with revision 8 and applies the headline to it | | Accepts revision 9 |

The conflict concerns article 12. Other articles remain editable. The editor can preserve unfinished input while refreshing the source. Refreshing the explorer's URL can reveal the new headline without changing any framing parameter.

The source determines the strength of the guarantee. A read followed by an unconditional write leaves a race. A collection of independent writes can succeed only in part. Voss supplies no global revision, lock or undo history across resources.

If a publish request loses its response, the outcome can be unknown. A source receipt or a later observation can establish the result. Revisiting a URL never replays the operation.

## Host boundary

The host gives a browser application access to capabilities outside its normal reach. Examples include reading a project file, watching a directory, running an approved command and contacting a service with host-held credentials.

A grant identifies the registered application, its trusted source, the operation and its scope. The host checks the calling document or function and the requested target on each call. A URL parameter can select a file within an allowed collection. It cannot expand the collection or enable a command. An installed project baba receives no ambient access to the project just because it is present.

The SDK connection exposes only the operations available to that document. A denied or unavailable capability produces an explicit result. The host keeps its credentials outside the iframe. A remote client authenticates to the instance and is subject to the same checks. Host records can identify the caller, operation, resource and outcome while omitting sensitive payloads.

### Home capabilities

Only the embedded Home document can request the desktop folder chooser (`chooseProject`) and confirm a project (`addProject`) through SDK writes. The chooser returns a preview and a temporary selection ID. Confirmation accepts the ID and registration name. The host resolves the directory from its pending selection. A new selection replaces the previous one, and an expired or consumed ID cannot register a project. The folder path stays out of URLs, pins and visits.

The `projectFolder` operation resolves a single registered project or worktree address. The HUD forwards the embedded Home document’s `projectFolder` read for its current location. Absolute paths stay out of registry listings, view URLs, pins and visits.

The embedded `voss/home` document has SDK reads for `environment` (registry metadata, project names and personal library records), `version` and `updates`. Its HUD operations can request a pin editor, copy a view link, unpin or refresh an observation. A library change invalidates the displayed snapshot. The document receives neither browser credentials nor other applications’ private storage or asset handles. The host identifies the calling application through its active channel. Naming a project in a frame grants no file access.

## Optional host functions

A baba can supply `baba.js` alongside `index.html`. Voss invokes its functions on demand with explicit inputs and scoped host access. No running browser, persistent JavaScript context or per-view database is required.

| Use | Input | Result |
| --- | --- | --- |
| Observe a pinned framing | Frame and authorized reads | Current description and [attention signals](hud.md#attention-while-closed) |
| Save through a domain operation | Article reference, expected revision and proposed patch | Source receipt, conflict, refusal or unknown outcome |
| Expose a specialized query to an agent | Resource references and query parameters | Domain data available to that caller |

Observation is read-only. A write requires a separate authorized invocation. The host can discard execution state after each call. A failed observation leaves the underlying work untouched.

Most agents can work directly through files, a CLI, an API or MCP. A baba with a rich human interface can have no corresponding agent interface at all.
