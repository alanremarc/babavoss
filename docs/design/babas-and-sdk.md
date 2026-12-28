[System design](../DESIGN.md)

# Babas and the SDK

The smallest baba is one `index.html`. Voss serves the application and the SDK it loads. The baba owns the entire interaction inside its view, from a single comparison to an editor with hours of continuous work.

## Discovery

The registry maps a scope, package and baba name to one application directory. In a skill, the package name is the skill name. A standalone registration can supply the same names without a skill file.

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

Personal babas are available across projects. A project can supply its own scope, such as `atlas-team`. The launcher can prefer that scope inside the project. A resolved URL includes the scope, so a later lookup from another directory still addresses the same application. A missing registration leaves the link unresolved. A similarly named installation in another scope cannot take its place.

A single page, a generated document and a compiled web application share the same entrypoint. Voss serves browser-ready files. It has no application build step or required client package. The host keeps private files, including its function entrypoint, out of the files served to the browser.

## One page

This small baba compares the readership of two articles using figures embedded in the page. A person can change the measure and share the resulting URL. The example uses only the SDK and browser APIs.

```html
<!doctype html>
<html lang="en">
  <meta charset="utf-8">
  <title>Atlas readership</title>
  <label>Measure
    <select id="measure">
      <option value="readers">Readers</option>
      <option value="returns">Returning readers</option>
    </select>
  </label>
  <p id="comparison"></p>
  <script src="/voss/sdk.js"></script>
  <script type="module">
    const voss = window.voss
    await voss.ready
    const measure = document.querySelector("#measure")
    const comparison = document.querySelector("#comparison")
    const figures = { readers: [820, 640], returns: [92, 130] }

    function render() {
      const key = voss.frame.current().measure ?? "readers"
      if (typeof key !== "string" || !Object.hasOwn(figures, key)) {
        measure.selectedIndex = -1
        comparison.textContent = "Unknown measure. Choose one above."
        return
      }
      measure.value = key
      const [a, b] = figures[key]
      comparison.textContent = `Article 12 · ${a}     Article 47 · ${b}`
      voss.hud.describe({ title: measure.selectedOptions[0].textContent })
    }

    measure.onchange = () => voss.frame.update({ measure: measure.value })
    voss.frame.subscribe(render)
    render()
  </script>
</html>
```

The same page can read figures from an authorized source. The framing language stays the same when the data moves.

## Browser contract

Voss owns the visible URL, history and HUD. The baba runs inside an isolated iframe. The SDK connects that document to Voss. Its `ready` promise resolves when the initial frame and connection are available.

| Interface | Responsibility |
| --- | --- |
| `voss.frame` | Read the frame, change it and observe navigation in either direction |
| `voss.hud` | Describe the view with a title, optional context, resource references and attention signals |
| `voss.open` | Request navigation to another addressed view, including one in a different baba |
| `voss.host` | Request authorized resource operations or invoke a named host function |
| `voss.agent` | Bring a proposed question and the current framing to the HUD for a new or existing thread |
| `voss.storage` | Store private preferences and application data scoped to the person and registered baba |

Only framing and presentation are intrinsic to opening a view. A baba can run without agent integration, host functions or private storage. The HUD can always copy the URL, even when the baba supplies no description.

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
  context: report.summary,
  resources: report.articles
}, frame)
```

Here `readReport` belongs to the explorer. The SDK carries its description without having to understand the report.

Leaving the document retires its SDK connection. A new document obtains its own connection and reads its initial frame from the URL.
