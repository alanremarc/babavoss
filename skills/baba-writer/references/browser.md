# Browser contract in this checkout

The player discovers `skills/<package>/babas/<name>/index.html` and `examples/<package>/babas/<name>/index.html` on startup. A new directory needs a restart. The link begins with `/b/project/<package>/<name>`. Personal packages use the data directory's `skills` folder and the `personal` scope.

The conventional source is `main.tsx` beside `index.html`. Use the baba-ui skill for React 19, TypeScript, Tailwind CSS 4, the shared Radix components and Lucide React. Run `bun run build:babas` to compile the project applications or pass one application directory. Commit source and exclude generated `assets/build/`.

The HTML shell loads `/voss/sdk.js`, `./assets/build/app.css` and `./assets/build/app.js`. The isolated document cannot use host cookies, native form submissions or arbitrary network calls. Plain HTML remains supported.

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

An optional `views.json` next to the page gives the picker named entry points. Each entry has a title and query fields for this baba. For example, `[{"title":"All articles","query":""},{"title":"Art","query":"topic=art"}]`.

- Give a view a short, recognizable name with `voss.hud.describe({title}, frame)`. Prefer the selected object or the query that leads to it. Keep private text and credentials out of descriptions.
- `voss.frame.update({ topic: "art", selected: ["12", "47"], focus: null })` changes the address. Null removes a key. Use a second argument of `{ replace: true }` during continuous gestures.
- `voss.open(url)` requests a new baba. The HUD can copy the current URL.
- `voss.storage.get(key)` and `voss.storage.set(key, value)` hold private preferences. Keys consist of letters, digits, dot, underscore and hyphen.
- `voss.host.read(name, input)` and `voss.host.write(name, input)` use explicitly granted resource operations. Surface denials and conflicts inline.

A private sibling `baba.js` can define a synchronous `function observe(frame, source)` returning `{title, attention: []}`. Each attention entry carries a stable key, reason and root-relative baba URL. The host supplies a read-only snapshot for registered sources. With no source the input is null. A refresh starts from scratch. Only `index.html` and public `assets/` are served.
