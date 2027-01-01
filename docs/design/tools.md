[Baba Voss](../DESIGN.md) / Target design

# Typed tools and generated interfaces

A tool declares an operation once. Voss derives the CLI command, help, browser binding and optional MCP tool from its contract. The following syntax illustrates the contract. What runs today is under [First implementation profile](#first-implementation-profile).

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

From another [device](installation.md#other-devices) the same command names the machine whose instance runs it.

```sh
voss --at desk --project atlas media preview ensure --clip 42
```

The optional MCP adapter publishes a corresponding tool with the same input schema. Each adapter translates its native syntax into the same operation and typed input. The string ID `"42"` stays a string. Missing required inputs, unknown fields and invalid values produce a validation error before execution.

```json
{ "preview": "p7", "revision": "r18", "status": "starting" }
```

The result says that a preview exists and is starting. It makes no claim that playback is ready. A second call from the editor can reuse the agent's preview. The tool defines the reuse key, here the library, clip, revision and preview settings. Concurrent requests for that key converge on one preview.

The generated binding sends a tool reference and data through the SDK. It does not import the tool implementation into the browser. The CLI adapter parses flags into the same data without constructing a shell command.

## Consequences

A tool can declare what its caller must know first. Each kind has one complete sentence:

```ts
consequence: { costs: "ElevenLabs charges by the length of the video." }
```

| Kind | Meaning | On the command line | In a menu |
| --- | --- | --- | --- |
| `destroys` | It cannot be undone | `--destroys` | for good |
| `reaches` | Other people or Production notice it | `--reaches` | reaches others |
| `costs` | Somebody is paid | `--costs` | costs |

The declaration holds for every input of the tool. Work with different consequences is therefore different tools. One tool can have several kinds.

On the command line the kinds come directly after `voss`, in the order of the table, and before `--at`:

```sh
voss --costs --project atlas media videos transcribe --path intro.mp4
```

A command whose words differ from the declaration is not started, and nothing is recorded. The answer says what would happen and how the command begins. The words are therefore visible to whoever reads the command, and an agent harness can match them at its start. Voss asks nobody and grants nothing here. Permission for an agent is a matter of its harness.

The document of a compiled baba receives the declared consequences of its tools. The baba hands each one to the [action](babas-and-sdk.md#interaction) that calls the tool, and that action shows it and asks first. Voss does not check a call from a baba for them, so a call without such an action starts without a question.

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
| Preview not opened on a device | The tool ran. Voss returns the reason in place of the result, without the address |
| Lost reply after dispatch | The effect may be unknown. A source receipt or later read can resolve it |

A retry is a new invocation. A tool can support a request key for deduplication. Voss cannot promise exactly-once effects across arbitrary systems. A CLI exit code, a browser exception and an MCP error all preserve this distinction.

The shared contract ends at the operation boundary. A tool may return links or contextual actions, but callers need no universal Surface document, session engine or workflow language.

## First implementation profile

A trusted build reads a skill's `tools/index.ts` declaration. It emits a private, versioned package with metadata and JavaScript. A baba derives its typed client from the type of the same declaration, so nothing is generated for it and no implementation reaches the browser. The compiled document carries the version it calls. A package digest binds discovery, grants and execution to the same bytes. Runtime discovery never imports the authoring module.

The first input vocabulary consists of named string, boolean and number fields with optional fields explicitly marked. Results support scalars, fixed words, nullable values, records, arrays and fixed objects. A command such as `voss --project atlas repository promptware files --file AGENTS.md` resolves the same operation as `tools.promptware.files({ file: "AGENTS.md" })` in the repository skill's browser client. The CLI derives flags and help from the registered metadata. A missing file produces an empty selection.

The initial execution profile runs synchronous read-only JavaScript in a disposable QuickJS context. Requested sources are fixed by the approved declaration. The host can supply a bounded snapshot of tracked text matching declared roots and suffixes, or a projection of the current scope's baba directory. No shell, long-lived process or arbitrary path operation is exposed to the implementation.

The [repository declaration](../../examples/repository/tools/index.ts) produces `dist/tools.json` inside the package. The development build treats this checkout as trusted and writes an approval to `dist/grants/project/<area>/<package>.sha256` at the repository root. Personal and registered installations read `<data>/grants/<scope>/<area>/<package>.sha256` independently of the project. The area is `skills` or `examples`. The file contains the SHA-256 digest of the package JSON. Discovery occurs at startup and execution rechecks the digest. Each grant binds a scope, package location and digest. The package binds individual operations to the CLI, specific local babas and optional observer reads. A new version needs a new grant. The browser never supplies a scope override. The CLI uses the same invocation service directly against the local installation.

Each authorized or rejected call records an attempt in the private store. The entry includes a generated ID, timestamp, interface, resolved caller and operation when known, version, scope, elapsed time and disposition. It contains neither request values nor results. [Diagnostics](diagnostics.md#local-implementation) reads these entries.

## Extended sources and effects

A `command` source runs a program of the project and hands its JSON result to the handler. Without a handler the printed JSON is the result. The declaration fixes the whole argument list. The host starts it without a shell in the project folder, or in the selected worktree, and writes the validated input to its standard input as JSON. `VOSS_CALLER` says `baba` or `cli`. A call brings at most 4 MB of input here and to a sealed store, and 64 KB to every other source. A run ends after 30 seconds or 5 MB of output. A program that fails, or prints something other than JSON, leaves the source unavailable. An object with the single key `error` is a refusal. Its text reaches the caller unchanged, and the history records only that the program refused. `write: true` declares an effect outside Voss. The program has the privileges of the desktop user, and it can change after the grant, because the package digest covers the declaration alone. Its grant `<package>.command.sha256` therefore expresses trust in the project folder. No observer can use this source.

A package can name folders of the project whose pictures, sounds and videos a baba shows (`files`), and other addresses whose pages, pictures, sounds and videos it shows (`origins`). The host serves the first under the random address of the document, by type, and never follows a link out of the project. The second become part of the content policy of the document once the person has granted them.

A package can name files and folders of the project for each of its babas to `watch`. While that baba is on screen, the host compares names, sizes and modification times, and the document learns that something changed. Its reads then run again through their tools. The document learns neither which file changed nor what it holds. A large folder is compared less often. Past 50,000 files the host reports the baba in its log and follows nothing.

A fixed GitHub GET endpoint belongs to the reviewed skill. The host fixes the service origin and read method and interpolates only a validated positive numeric ID. The skill projects the response into its output contract. Observers select an approved read by the presence or exact value of a framing field, with an explicit default. No observer can request a write.

An audit snapshot is scoped by installation. Access to audit reads, retention changes, sealed revisions, agent threads and notes uses additional sibling grant files named `<package>.<capability>.sha256` for `audit`, `retention`, `sealed`, `threads` and `notes`. The development build explicitly selects these grants per package. Registered projects cannot inherit them.

A sealed store belongs to one package. Only the browser can read encrypted envelopes or append one at the expected revision. A separate metadata read returns the current revision. Keys and plaintext stay inside the document. A `threads` declaration carries named patterns, and its snapshot names the patterns each failed call matched. A `note` or `close` handler accepts or refuses the input, and the host commits exactly that input. Retention and append handlers propose a numeric result. The host validates that result and the exact operation parameters before committing the change. The append operation preserves the version-one envelope size limit and rejects a conflicting revision.
