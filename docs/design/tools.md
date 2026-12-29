[Baba Voss](../DESIGN.md) / Target design

# Typed tools and generated interfaces

A tool declares an operation once. Voss derives the CLI command, help, browser binding and optional MCP tool from its contract. The following syntax illustrates the contract. The authoring library, schema format and transport encoding remain open.

## One definition

```ts
import { ensurePreview } from "./preview-service.ts"

export const ensure = tool({
  name: "media.preview.ensure",
  description: "Start or reuse a preview for this clip at its current revision.",
  input: object({ clip: string() }),
  output: object({
    preview: string(),
    revision: string(),
    status: oneOf("starting", "ready")
  }),
  run: ({ clip }, context) => ensurePreview(context.scope, clip)
})
```

The skill supplies `ensurePreview`. Voss resolves `context.scope` from the caller and the selected project. The skill understands clips and FFmpeg. A different tool can wrap an existing CLI, filesystem operation, API or daemon.

## One invocation through different clients

The agent can discover the contract with `voss --project atlas media preview ensure --help`. The editor already has that scope from its URL.

```sh
voss --project atlas media preview ensure --clip 42
```

```ts
await tools.media.preview.ensure({ clip: "42" })
```

The optional MCP adapter publishes a corresponding tool with the same input schema. Each adapter translates its native syntax into the same operation and typed input. The string ID `"42"` stays a string. Missing required inputs, unknown fields and invalid values produce a validation error before execution.

```json
{ "preview": "p7", "revision": "r18", "status": "starting" }
```

The result says that a preview exists and is starting. It makes no claim that playback is ready. A second call from the editor can reuse the agent's preview. The tool defines the reuse key, here the library, clip, revision and preview settings. Concurrent requests for that key converge on one preview.

The generated binding sends a tool reference and data through the SDK. It does not import the tool implementation into the browser. The CLI adapter parses flags into the same data without constructing a shell command.

## Domain operations

| Operation | Domain guarantee |
| --- | --- |
| `media.preview.ensure` | Returns a new or existing preview for the requested source |
| `media.preview.status` | Reads readiness or failure for a preview ID |
| `media.preview.stop` | Requests shutdown of the specified preview |
| `media.timeline.save` | Applies an edit against the expected source revision or reports a conflict |

The agent and the baba have the same operation vocabulary. Each call is separately authorized. Dragging a handle and opening an outline are local interactions. Saving a cut is a domain operation usable by either client.

## Results and failures

A successful invocation returns the declared result. A failure carries a stable reason, a safe explanation and an invocation ID when available. The adapters preserve the meaning of the failure even when they present it differently.

| Evidence | Meaning |
| --- | --- |
| Unknown tool, denied access or invalid input | Voss did not start the implementation |
| Domain refusal or revision conflict | The tool rejected the proposed change and can identify the relevant resource |
| Confirmed completion | The operation delivered its declared result, which may be a reference to ongoing work |
| Lost reply after dispatch | The effect may be unknown. A source receipt or later read can resolve it |

A retry is a new invocation. A tool can support a request key for deduplication. Voss cannot promise exactly-once effects across arbitrary systems. A CLI exit code, a browser exception and an MCP error all preserve this distinction.

The shared contract ends at the operation boundary. A tool may return links or contextual actions, but callers need no universal Surface document, session engine or workflow language.
