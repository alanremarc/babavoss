# Browser contract

## Name the fields

Write a real query that one person could give another, such as `problem=tests&days=14`. Give each field a default, a type and a meaning when its resource has disappeared. Leaving a level removes its field. The draft stays in the system that owns it and transient typing in the document. The comparison or selection goes into the address.

Before handing over, check a fresh opening and both directions of browser history. For a baba that reads or writes through the host, check that a denied read says so and that a failed save keeps the person's work.

## Where babas live

For the installed player, `~/.local/bin/voss list` shows the exact scopes and URLs. Personal babas live under `skills/<package>/babas/<name>` in the user data directory. Register trusted projects through voss-install. Restart after adding an application. Only browser-ready files are served.

## Development checkout

The player discovers `skills/<package>/babas/<name>/index.html` and `examples/<package>/babas/<name>/index.html` on startup. A new directory needs a restart. The link is `/<project>/<name>`. Baba names must be unique within the project. Use `./<name>` to open a sibling baba. Personal packages use the data directory's `skills` folder and the `personal` scope.

The conventional source is `main.tsx` beside `index.html`. Use the [starters](conventions.md) for React 19, TypeScript, Tailwind CSS 4, the shared Radix components and Lucide React. Run `bun run build:babas` to compile the project applications or pass one application directory. Commit source and exclude generated `assets/build/`.

The HTML shell loads `/_/sdk.js`, `./assets/build/app.css` and `./assets/build/app.js`. The isolated document cannot use host cookies, native form submissions or arbitrary network calls. Plain HTML remains supported.

```tsx
import { Button, field, mount, update, useDescription, useFrame } from "@voss/baba"

function Topics() {
  const frame = useFrame()
  const topic = field(frame, "topic") || "All topics"
  useDescription(frame, { title: topic })
  return <Button onClick={() => update({ topic: "Art" })}>{topic}</Button>
}
mount(<Topics />)
```

## Skill tools in this checkout

Declare operations in `tools/index.ts` at the skill root using `tool` and `Package` from `@voss/tools`. Each `group.method` declares input, output, source and permitted callers. A handler receives the validated input and a read-only snapshot. Use `none`, `directory`, `tracked` with literal roots and a suffix, or `github` with a fixed repository and GET endpoint. An observer can name an empty-input read and select another with `observeWhen`. Audit history, retention, sealed data, agent threads and notes need separate grants. Keep writes out of observers.

Only build reviewed skill code. The build imports the authoring module with local privileges. For a trusted development package, run `bun run build:tools --checkout examples/<package>` to generate and approve that version. Use `bun run build:tools examples/<package>` to generate without approval. Rebuild the baba and restart the player after updating tools. Registered projects require independent grants in private storage.

Import `{ tools }` from `../../dist/client.ts` in the baba. For example, `await tools.promptware.files({ file: "AGENTS.md" })` invokes the same contract as `voss repository promptware files --file AGENTS.md`. Keep tool implementations out of the web bundle.

## Direct SDK access

```js
await voss.ready
function render() {
  const frame = voss.frame.current()
  const topic = frame.topic ?? "all"
  document.querySelector("output").textContent = String(topic)
  voss.hud.describe({ title: "Topic · " + topic }, frame)
}
voss.frame.subscribe(render)
render()
```

The document stays loaded while its baba is open, and one document serves every open view of it. Subscribe to the frame and render what it says each time. Voss shows a view once the calls made on arrival have answered, so request what the first screen needs right away and leave slower extras for later. Refresh older data on the window event `voss:resume`.

An optional `views.json` next to the page gives Home named entry points. Each entry has a title and query fields for this baba. For example, `[{"title":"All articles","query":""},{"title":"Art","query":"topic=art"}]`.

- Give a view a short, recognizable name with `voss.hud.describe({title}, frame)`. Prefer the selected object or the query that leads to it. Keep private text and credentials out of descriptions.
- `voss.frame.update({ topic: "art", selected: ["12", "47"], focus: null })` changes the address. Null removes a key. Use a second argument of `{ replace: true }` during continuous gestures.
- `voss.open(url)` requests a new baba. The HUD can copy the current URL.
- `voss.storage.get(key)` and `voss.storage.set(key, value)` hold private preferences. Keys consist of letters, digits, dot, underscore and hyphen.
- Use generated bindings for skill operations. The embedded Home document alone uses `voss.host` to access private player controls. Surface denials and conflicts inline.

A private sibling `baba.js` can define a synchronous `function observe(frame, source)` returning `{title, attention: []}`. Each attention entry carries a stable key, reason and root-relative baba URL. The host supplies a read-only snapshot for registered sources. With no source the input is null. A refresh starts from scratch. Only `index.html` and public `assets/` are served.
