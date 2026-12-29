[System design](../DESIGN.md)

# Babas and the SDK

The smallest baba is one `index.html`. Voss serves the application and the SDK it loads. The baba owns the entire interaction inside its view, from a single comparison to an editor with hours of continuous work.

## Discovery

The registry resolves a scope and baba name to one application directory. The scope, package and baba name together identify the installation for resource grants and private storage. In a skill, the package name is the skill name. A standalone registration can supply the same names without a skill file.

```text
editorial/
├── SKILL.md
└── babas/
    ├── explorer/
    │   ├── index.html
    │   ├── assets/
    │   └── baba.js
    └── editor/
        └── index.html
```

| Reader | What it receives |
| --- | --- |
| Agent | A skill describing the domain, available babas, useful framings and the meaning of their parameters |
| Browser | The selected `index.html`, its assets and the SDK served by Voss |
| Host | An optional [`baba.js`](resources-and-host.md#optional-host-functions) for operations outside the browser |

Personal babas are available across projects. A project can supply its own scope, such as `atlas-team`. Home filters by scope when a project is selected. A resolved URL includes the scope, so a later lookup from another directory still addresses the same application. A missing registration leaves the link unresolved. A similarly named installation in another scope cannot take its place.

A single page, a generated document and a compiled web application share the same entrypoint. Voss serves browser-ready files. It has no application build step or required client package. The host keeps private files, including its function entrypoint, out of the files served to the browser.

The player embeds the Baba Voss baba and its named views. Its reserved two-part identity `voss/home` cannot be registered by a project or personal folder. It is present even in an empty installation. Its [Home framing](hud.md#home) selects registry entries without changing the instance or the working directory.

## Conventional React application

The HUD and conventional babas share React 19, TypeScript, Tailwind CSS 4, Lucide React, and the repository's shadcn-style primitives built on Radix UI. Each document has its own React root. A shared theme supplies Inter, type sizes, appearance, spacing and interaction states. The SDK remains the runtime boundary for every stack.

```text
babas/explorer/
├── index.html
├── main.tsx
├── views.json           optional
├── baba.js              optional headless observer
└── assets/build/        generated browser assets
    ├── app.js
    └── app.css
```

Bun compiles each browser entrypoint and the Tailwind utilities used by its source graph before the player starts. The application HTML loads the stylesheet, the host's SDK and the application bundle. The Voss host serves those files without compiling code. The source and private observer stay outside the asset directory.

The build-time import `@voss/baba` supplies typed SDK access, React hooks and shared UI components. A view subscribes to the current frame. The captured frame accompanies asynchronous descriptions so late results cannot describe a different navigation. A document can also use the SDK directly from a single HTML page.

The shared UI has two navigation layouts. Workspace keeps repeated selection and inspection together. Reader gives the document a persistent toolbar and a scroll area independent of the collection and optional outline. At narrower widths the outline and then the collection move into dialogs. A change of width leaves the document mounted.

## Browser contract

Voss owns the visible URL, history and HUD. The baba runs inside an isolated iframe. The SDK connects that document to Voss. Its `ready` promise resolves when the initial frame and connection are available.

| Interface | Responsibility |
| --- | --- |
| `voss.frame` | Read the frame, change it and observe navigation in either direction |
| `voss.hud` | Report a view title, optional attention signals and pending edits |
| `voss.open` | Request navigation to another addressed view, including one in a different baba |
| `voss.host` | Request authorized resource operations or invoke a named host function |
| `voss.storage` | Store private preferences and application data scoped to the person and registered baba |

Only framing and presentation are intrinsic to opening a view. A baba can run without host functions or private storage. The HUD can always copy the URL, even when the baba supplies no description.

## Named views

An optional sibling `views.json` contains an ordered list of view titles and query strings. The registry combines each query with the owning baba's path. An empty query names its default view. The registry exposes these entries before the application runs. Opening a named view has the same effect as following the corresponding URL directly.

```json
[
  { "title": "Latest release", "query": "" },
  { "title": "Failed releases", "query": "result=failure" }
]
```

A query contains only URL-encoded fields, without a leading question mark, fragment, or destination path. A malformed list leaves the application accessible by its default URL. The title of a personal pin takes priority over the supplied name. Views without either name use the title reported by the running baba.

## Navigation contract

- `voss.frame.current()` returns a snapshot of the decoded [framing](framing.md#address). Editing the snapshot has no effect on navigation.
- `voss.frame.update(patch, options)` merges query fields. A string sets one value, a nonempty array sets repeated values and `null` removes the key. Unmentioned fields survive. The default adds a history entry. `{ replace: true }` replaces the current entry.
- `voss.frame.subscribe(listener)` returns an unsubscribe function. Each effective change, including Back and Forward within the baba, updates the snapshot before notifying listeners. Applying an unchanged frame produces no event.

The HUD associates descriptions with the navigation that produced them. A new framing clears the previous description. Late results from an earlier navigation cannot describe the current view. For an asynchronous read, the second argument of `describe` identifies the snapshot that initiated the read. The SDK distinguishes separate visits even when their query values match.

```js
const frame = voss.frame.current()
const report = await readReport(frame)
voss.hud.describe({
  title: report.title,
  attention: report.attention
}, frame)
```

Here `readReport` belongs to the explorer. The SDK carries its description without having to understand the report.

A retained document receives its current frame on return. A resource refresh preserves the displayed data for the same key until the new read completes. Destroying the document retires its SDK connection. A new document obtains its own connection and reads its initial frame from the URL.

## Standalone HTML

Alongside the SDK, Voss serves a stylesheet at `/_/ui.css` and an optional browser script at `/_/ui.js`. The latter exposes `vossUI` with the HUD's icons, navigation groups, counted lists, selected rows, keyboard selection and detail controls. The baba supplies the domain objects, labels, selection and callbacks. The components perform no host calls, navigation or persistence on their own.
