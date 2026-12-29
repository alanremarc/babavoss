[Baba Voss](../DESIGN.md) / Current player

# Monorepo profile

This profile describes the player at commit `893caef4`. The proposed skill runtime extends that baseline.

| Capability | Current implementation | Target addition |
| --- | --- | --- |
| Discovery | Registered application directories and named views | Discoverable typed tool contracts |
| Human interaction | Home, floating HUD, sandboxed babas and browser SDK | Generated bindings to granted tools |
| Agent access | Skills, `voss list`, framing URLs and external tools | Generated CLI and optional MCP adapter |
| Host execution | Explicit resource handlers and read-only observers | General tool invocation and optional supervision |
| Evidence | Visits, pins, observations and attention | Invocation audit and Diagnostics baba |

## Composition

[The player entrypoint](../../host/cmd/voss/main.go) wires the Go host to the embedded HUD, Home and SDK. With `VOSS_HOME` it selects a [personal installation](installation.md). Otherwise the working directory supplies the built-in project and `BABAVOSS_DATA` selects private storage, defaulting to `.local/voss/`. The checkout can also read explicit project registrations.

The built-in project's internal scope is `project`. Its URL uses the checkout name when valid, otherwise `project`. That address takes precedence over an identically named registration. The legacy `host/cmd/babavoss` binary, session engine, database and credentials remain separate.

The [registry](../../host/internal/adapters/outbound/local/apps.go) discovers `<package>/babas/<name>/index.html`. The document and public assets have application-specific handles. A handle carries no authority to call the host API. Optional `views.json` supplies an ordered list of title and query pairs. An empty query selects the default. A malformed list leaves the default address available.

## Current operation boundary

The [browser SDK](../../hud/contracts/sdk.ts) exposes `voss.host.read(name, input)` and `voss.host.write(name, input)`. The [player](../../hud/views/player.tsx) identifies the active caller, and the [host](../../host/internal/app/player/player.go) dispatches recognized operations. The checkout binds its example handlers to specific installations. Another registered project with a similarly named baba receives none of those grants.

| Baba | Access and identity |
| --- | --- |
| Home | Registry and personal library, selected folder lookup, native folder choice and registration, release status and personal view actions |
| Promptware | Tracked Markdown in the selected checkout, plus links from skills to their babas. A linked worktree changes the source files while the registered code stays fixed. |
| Repository pulse | Read-only issues, repository metadata and a sample of the latest 100 commits from `alanremarc/babavoss`. The activity chart spans 28 UTC days. |
| Deployment | Local workflow definitions, the latest 50 workflow runs and jobs for a selected run. No dispatch or release operation. |
| Asombro | An encrypted local notebook with revision checks and encrypted recovery history. The unlocked text and passphrase stay in the document. |

The editor of a URL can change the selection within these limits. Promptware uses a relative file path and one-based source line. A removed worktree or missing line remains unavailable. Repository pulse and Deployment share a full commit revision for cross-navigation. A run outside the selected sample stays unresolved. Asombro exposes only the notebook address. Restoring a previous notebook creates a new revision against the expected current revision. Local history cannot recover a lost disk or passphrase.

An optional private `baba.js` defines a read-only observation for a framing. On explicit refresh the [observer](../../host/internal/adapters/outbound/local/observe.go) evaluates it in a fresh QuickJS context with a host-selected source snapshot. It has no persistent application runtime. General skill-provided tools and a Diagnostics baba are absent from this implementation.

## Browser implementation

A conventional baba has its own React 19 root with strict TypeScript, Tailwind CSS 4, Radix UI, Lucide React and [shared components](../../hud/baba.ts). The build bundles application code and styles into `assets/build/`. Voss serves ready files and `/_/sdk.js`. A single HTML file can use the SDK directly.

Home, Promptware, Repository pulse and Deployment are eligible for document reuse. Inactive documents remain hidden and inert. The SDK rejects calls from inactive channels. A returning reader receives its current frame. The private notebook uses full navigation and requires a fresh unlock after leaving. The [open stack](hud.md#open-stack) remembers URLs separately from mounted documents.
