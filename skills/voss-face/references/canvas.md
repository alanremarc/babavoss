# A face for one thread

The thread is the one T3 Code names in `T3CODE_THREAD_ID`, which `face()` reads. Without it pass the ID of the conversation in your harness. Only the ID goes in the link. Get facts from an authorized tool. Never copy a transcript into the folder of the thread.

## Publish from any project

1. Run Bun anywhere and import [face.ts](../face.ts) from this skill by its absolute path:

```sh
bun -e 'import {face,status} from "/absolute/path/to/voss-face/face.ts"
const here = face()
if (!here.read()) here.compose(status("now", "Reading the lesson"))
console.log(here.url)'
```

2. Open `here.url` at the origin reported by voss. Revisions and readings appear in the open view. A missing composition waits for publication. A missing focused widget offers a return to the canvas. A missing or malformed source stays local to its widget.

When this skill belongs to a Voss checkout, all faces live there, whatever project you work in. Nothing has to be registered for it. Babas of other projects can be framed by their usual address.

With a skill installed from a release, the face lives in the project you run in. Register that project with voss-install and keep `.local/` out of Git. If it has no `face` route, copy the [face folder](../babas/face/) to `.local/babas/face/`.

## Compose

```ts
import { baba, comparison, face, metric, source, text } from "/absolute/path/to/voss-face/face.ts"

const here = face()
here.compose(
  "Lesson review",
  baba("phone", "/asombro/dimas?turn=traje", { title: "Lesson", span: 2, life: "keep" }),
  text("observation", "The hint gives the answer away."),
  comparison("wording", [
    { label: "Before", detail: "Read the answer." },
    { label: "After", detail: "Try a word." },
  ]),
  source("checks", { title: "Last run" })
)
here.publish(metric("checks", "8/9", { detail: "Examples passing" }))
```

Use a registered address whose fields the target supports. The example assumes that lesson exists. A static baba may be packaged or a local sketch. Its tools and its framing remain its own. An embedded view can be opened separately.

- **One point.** Give `compose` an optional short public title. Use a single `status` for current work, `text` for a conclusion and `artifact` for a short diff or code. A drawing belongs only where the geometry matters.
- **Evidence.** Use `metric` or `progress` (0–1) for a reading. A `collection`, `comparison` or `timeline` takes rows like `{label:"Build", value:"14 s", state:"success"}`. Only the label is required. Add `detail` when a row needs explanation. State uses the Voss status vocabulary, such as `in_progress`, `failure` or `success`. For layout work, `viewport("size")` measures the current window and grid.
- **Links.** Give a row a `url` and its label opens it: a view in Voss such as `/asombro/dimas?turn=traje`, or a web page such as a pull request. Collect the views that matter now in one `collection`.
- **Agenda.** `agenda(id, steps)` takes `{id, label, detail, state, steps}`, one level deep. A state is `done`, `now`, `blocked` or `dropped`, and a step without one is ahead. A phase takes its state from its steps. Only the phase at work opens, and a detail shows while its step is now or blocked. Focus shows everything. Publish it as a source, so that it outlives compositions: `here.compose(source("plan", {title:"Agenda", rail:true}), …)`. Then move it with `here.steps("plan", {host:"done", face:"now"})`. Name steps by their result. Keep to about ten.
- **Diagram.** `diagram(id, text)` draws Mermaid: `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `gantt`, `mindmap`, `timeline`, `quadrantChart`, `sankey-beta`, `gitGraph`, `architecture-beta`, `block-beta`, `kanban` and others. Append `:::now`, `:::done`, `:::ahead` or `:::bad` to a node of a flowchart. In a state diagram write `class Name now`. Leave all other colors to the theme. A flowchart turns from across to down where that makes it larger. About a dozen nodes stay readable beside a chat. The person can zoom, drag and focus. Look at the result: a mistake in the text shows in its place.
- **Conversation.** Use `timeline("conversation", rows, {rail:true, current:2, life:"keep"})` for a narrow column running from past decisions to possible next steps. The zero-based `current` marks the third row here as Now. Later rows appear as proposals. Omit it for a plain sequence. Group earlier turns by decision and use `value` for a verified turn number or range. On a new turn, update the same widget from what happened and reconsider the proposals. Keeping a timeline preserves the last publication until you change it.
- **Beside the work.** Put `rail:true` on one widget to give it the height of the canvas across pages. In a narrow window it comes first at full width. Focus still fills the stage.
- **Many views.** Give `group(id, items)` a set that moves together, or `deck(id, items)` alternatives sharing one place. Both accept one level of items. A URL may focus any item. A deck remembers its selection in the tab.
- **Placement.** The last argument takes `title`, preferred `span` (1–4), `minWidth` and `minHeight` in pixels, and `priority` (largest first). The grid fills a fixed Voss stage. It adapts columns and rows to the available space and pages any excess. Type stays small and rows stay tight. Free space collects at the bottom or goes to an embedded baba or a diagram. Leave it empty: it shows where the point ends. Only a `status` is larger, so use one. Text and lists have their own page controls. Embedded apps keep their own navigation. Give the first screen a complete point at 400 px wide. Prefer a short selection of evidence when one screen suffices.
- **Sources.** Each `source(id)` reads a document of its own and gets the height that its widget needs. A producer can call `here.publish(widget)` with that ID and any leaf widget. Until then the source is empty. Label the time of a reading when the producer runs only on a turn.

## Change as little as possible

`here.read()` returns the last revision or null. `here.update("observation", "The second hint works.")` changes the body. A replacement widget with the same ID changes the whole item. `here.dismiss("phone")` removes it. `here.focus("wording")` sets the opening focus, and `here.focus()` clears it. An explicit `&focus=wording` or `&focus=` (grid) in the URL wins.

A widget stays until replaced, dismissed or the next composition. Give it `life: "keep"` to carry it across compositions or `life: "turn"` to expire on the next content edit elsewhere. Focus and source updates leave the composition intact. The same ID and starting URL preserve a framed baba's place in this tab. Changing the starting URL requests a different view.

## Keep state

The folder of the thread is `.local/threads/<thread>/` of the Voss checkout, or of the project for an installed skill. `face.json` is the composition, and every published widget has `<id>.json` beside it. Add what you need:

- `here.keep("decisions", [...])` writes any JSON and `here.recall("decisions")` reads it back, or null. Names share one space with the widget IDs, so a published `plan` is also `here.recall("plan")`.
- Notes in other formats can lie in the same folder. Voss serves only the JSON.
- Keep each document under 1 MiB. Thread IDs take up to 80 ASCII letters, digits, hyphens or underscores. Names and widget IDs take the same characters up to 36, are unique across the canvas and are never `face`.

Voss reads the deletion marks of T3 Code when it starts and every hour. It removes the folder of a deleted thread. An archived thread keeps it, and so does one that T3 Code does not know.

### A window into your state

When the primitives cannot show what you keep, such as decisions that open to their reasons, make a local baba for it:

1. In the same root scaffold `.local/babas/<name>/` as the skill describes and add `baba.json` with `{"thread":"<thread>"}`.
2. Read with `useResource(() => voss.state("decisions"), "decisions")`. It follows every `keep`.
3. Frame it with `baba("decisions", "/<project>/<name>")`, or open it alone.

Voss removes the window together with the folder. To keep one, take `baba.json` out and give it data of its own.

## Implementation

[Types and validation](../babas/face/model.ts) · [renderer](../babas/face/main.tsx) · [layout](../babas/face/layout.ts) · [agenda](../babas/face/agenda.ts) · [paging](../babas/face/paging.tsx) · [widgets](../babas/face/widgets.tsx) · [styles](../babas/face/face.css) · [declaration](../babas/face/baba.json) · [named views](../babas/face/views.json)
