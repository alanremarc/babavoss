[Baba Voss](../DESIGN.md) / Current player

# Monorepo profile

Repository and Diagnostics provide [typed operations](tools.md#extended-sources-and-effects). Home retains private player controls.

| Component | Current implementation |
| --- | --- |
| [Authoring](../../hud/contracts/tools.ts) | A package exports literal input and output types, source requirements, callers and synchronous handlers. |
| [Build](../../scripts/build-tools.ts) | Bun emits a private, versioned package. A baba takes the types of its client from the same definition. |
| [Discovery](../../host/internal/adapters/outbound/local/skill_tools.go) | Approved packages contribute operations and optional baba metadata to a scope. |
| [Invocation](../../host/internal/app/player/invoke.go) | The CLI, active baba and pin observer share authorization, validation and private evidence. |
| [CLI](../../host/internal/adapters/inbound/player/cli.go) | The registry provides command names, field types, help and JSON results. |

## Composition

[The player entrypoint](../../host/cmd/voss/main.go) wires the Go host to the embedded HUD, Home and SDK. With `VOSS_HOME` it selects a [personal installation](installation.md). Otherwise the working directory supplies the built-in project and `BABAVOSS_DATA` selects private storage, defaulting to `.local/voss/`. The checkout can also read explicit project registrations.

The built-in project's internal scope is `project`. Its URL uses the checkout name when valid, otherwise `project`. That address takes precedence over an identically named registration. The legacy `host/cmd/babavoss` binary, session engine, database and credentials remain separate.

The [registry](../../host/internal/adapters/outbound/local/apps.go) discovers folders `<package>/babas/<name>/` that hold a `main.tsx` or an `index.html`. A baba without a title of its own is called by its folder name. The document and public assets have application-specific handles. A handle carries no authority to call the host API. Optional `views.json` supplies an ordered list of title and query pairs. An empty query selects the default. A malformed list leaves the default address available.

Each project also has a local package at `.local/babas/<name>/`. The registry reads it when listing babas or resolving an address, including after startup. Its babas use the same project URLs and named views, with no tool bindings. A packaged baba already registered at that address takes precedence. Moving a local baba into a package under the same name preserves the URL once the package is loaded.

## Current operation boundary

The [browser SDK](../../hud/contracts/sdk.ts) exposes `voss.invoke(name, input, version)` alongside `voss.host.read(name, input)` and `voss.host.write(name, input)`. The [player](../../hud/views/player.tsx) identifies the active caller, and the [host](../../host/internal/app/player/player.go) dispatches recognized operations. The checkout grants capabilities to specific package versions. Another registered project with a similarly named baba receives none of those grants.

| Baba | Access and identity |
| --- | --- |
| Home | Registry and personal library, folders of the machine, project registration, release status and personal view actions |
| Diagnostics | Problems from agent threads and invocation history, agents' notes, single calls, and explicit retention changes. |
| Promptware | Tracked Markdown in the selected checkout, plus links from skills to their babas. A linked worktree changes the source files while the registered code stays fixed. |

The editor of a URL can change the selection within these limits. Promptware uses a relative file path and one-based source line. A removed worktree or missing line remains unavailable.

An optional private `baba.js` defines a read-only observation for a framing. On explicit refresh the [observer](../../host/internal/adapters/outbound/local/observe.go) evaluates it in a fresh QuickJS context with a host-selected source snapshot. It has no persistent application runtime. Promptware binds its observer to `repository.promptware.files` with empty input. An invocation records the outcome independently of the resulting observation.

## Browser implementation

The [framework](../../hud/baba.ts) consists of shadcn-style primitives on Radix UI, layouts, parts for objects and hooks for the address and resources. The [framework build](../../scripts/build-framework.ts) turns it into JavaScript modules and one stylesheet, named by their content, and embeds them. Tailwind CSS 4 styles the framework itself. The [compiler](../../host/internal/adapters/outbound/local/compile.go) is esbuild inside the host. The [type file](../../skills/babavoss/references/voss.d.ts) is generated from the same source and describes every export. The [design system](../../skills/babavoss/babas/design-system/main.tsx) is a baba that shows each part with its example.

Home is embedded with its own build. The HUD shares the same component sources.

The host [inserts](../../host/internal/adapters/inbound/player/page.go) the [HUD](../../hud/views/player.tsx) and what it needs to draw at once into the document of a baba. Without valid access it serves the [sign-in page](../../hud/views/access.tsx) in its place. The [open stack](hud.md#open-stack) remembers URLs in the tab, because each of them is a [page of its own](hud.md#switching). The host compiles the script engine at startup, ahead of the first invocation.
