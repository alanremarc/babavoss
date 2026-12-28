# Browser contract in this checkout

The player discovers `skills/<package>/babas/<name>/index.html` and `examples/<package>/babas/<name>/index.html` on startup. A new directory needs a restart. The link begins with `/b/project/<package>/<name>`. Personal packages use the data directory's `skills` folder and the `personal` scope.

Load `<script src="/voss/sdk.js"></script>` before the application. Use inline code or a browser bundle under `assets/`. Load `/voss/ui.css` for the shared visual conventions. The isolated document cannot use host cookies, native form submissions or arbitrary network calls.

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

- `voss.frame.update({ topic: "art", selected: ["12", "47"], focus: null })` changes the address. Null removes a key. Use a second argument of `{ replace: true }` during continuous gestures.
- `voss.open(url)` requests a new baba. `voss.agent.ask(question)` opens the HUD composer for review.
- `voss.storage.get(key)` and `voss.storage.set(key, value)` hold private preferences. Keys consist of letters, digits, dot, underscore and hyphen.
- `voss.host.read(name, input)` and `voss.host.write(name, input)` use explicitly granted resource operations. Surface denials and conflicts inline.

A private sibling `baba.js` can define a synchronous `function observe(frame, source)` returning `{title, attention: []}`. Each attention entry carries a stable key, reason and root-relative baba URL. The host supplies a read-only snapshot for registered sources. With no source the input is null. A refresh starts from scratch. Only `index.html` and public `assets/` are served.
