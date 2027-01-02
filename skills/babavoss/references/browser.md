# Browser contract

## Name the fields

Write a real query that one person could give another, such as `problem=tests&days=14`. Give each field a default, a type and a meaning when its resource has disappeared. Leaving a level removes its field. The draft stays in the system that owns it and transient typing in the document. The comparison or selection goes into the address.

Before handing over, check a fresh opening and both directions of browser history. For a baba that reads or writes through the host, check that a denied read says so and that a failed save keeps the person's work.

## Where babas live

| Installation | Folder | Address |
| --- | --- | --- |
| Checkout of Voss, or a registered project | `<package>/babas/<name>/` under `skills/`, `.agents/skills/` or `examples/` | `/<project>/<name>` |
| Local to the checkout or a registered project | `.local/babas/<name>/` in the project root | `/<project>/<name>` |
| Personal | `skills/<package>/babas/<name>/` in the user data directory | `/personal/<name>` |

A baba is a `main.tsx` in that folder. Voss compiles it each time it opens, so reload after an edit and restart Voss for new packaged babas. Local folders are discovered on open, have no tool grants and yield to an installed baba of the same name. `views.json` is optional. Baba names are unique within a project. Open a sibling with `./<name>`. For the installed player, `~/.local/bin/voss list` shows the scopes and URLs. Register trusted projects through voss-install.

The baba is the page itself, with the switcher in a shadow root. It reaches no server but Voss, and native form submissions are blocked.

```tsx
import { Button, field, mount, update, useDescription, useFrame } from "voss"

function Topics() {
  const frame = useFrame()
  const topic = field(frame, "topic") || "All topics"
  useDescription(frame, { title: topic })
  return <Button onClick={() => update({ topic: "Art" })}>{topic}</Button>
}
mount(<Topics />)
```

A folder with an `index.html` is served as it is, together with public files under `assets/`. Use that for a page that needs no framework or brings its own build. It loads `/_/sdk.js` for the calls below.

## Tools

Declare operations in `tools/index.ts` at the skill root using `tool` and `Package` from `@voss/tools`. Each `group.method` declares input, output, source and permitted callers. The source is almost always a `command`, a program of the project. `tracked` reads files that Git knows, `github` one fixed GET endpoint and `directory` the installed babas. Their handler receives the input and a read-only snapshot. A `command` needs a grant of its own.

Only build reviewed skill code. The build imports the authoring module with local privileges. Run these in the checkout of Voss, then restart Voss:

| Package | Command |
| --- | --- |
| Of the checkout, trusted | `bun run build:tools --checkout examples/<package>` |
| Of a registered project | `bun run build:tools --grant <data directory> <project> <absolute package folder> [command] [origins]` |
| Without approval | `bun run build:tools <package folder>` |

The baba takes its calls from the type of the declaration, so nothing is generated and the type checker sees every field:

```ts
import { client } from "voss"
import type skill from "../../tools/index.ts"
export const tools = client<typeof skill>()
```

`await tools.promptware.files({ file: "AGENTS.md" })` is then the same call as `voss repository promptware files --file AGENTS.md`. Keep tool implementations out of the web bundle.

### A program of the project

A `command` source is the way to data that only code of the project can reach.

```ts
"films.cut": tool({
  description: "Cut a film to a length in minutes.",
  cli: true,
  babas: ["films"],
  input: { film: "string", minutes: "number" },
  output: { fields: { state: { one: ["rough", "locked"] }, due: { nullable: "string" } } },
  source: { kind: "command", run: ["bun", ".agents/skills/cinema/tools/run.ts", "cut"], write: true },
})
```

- The input arrives as JSON on standard input. What the program prints as JSON is the result, and a handler is only needed to change it.
- Printing `{ "error": "A locked film cannot be cut" }` refuses. The baba gets those words as the message of the error. A crash only says that the source could not be read.
- An input such as `wasTitle` is `--was-title` on the command line.
- A picture or a sound that is no file yet travels as a `data:` address in the result, for `Preview`. A run gives at most 5 MB, so it has at most 3.5 MB.
- `VOSS_CALLER` is `baba` or `cli`, which tells a person from an agent.
- Set `write: true` when it changes something. A run has 30 seconds and 5 MB.
- `babas: { films: { title: "Films", watch: ["films.json", "notes"] } }` names files and folders of the project. When one changes, every `useResource` of the open baba reads again. Without it a person sees what an agent wrote only after a refresh. Name the narrowest folders, 50,000 files at most. It sees neither `.git` nor files outside the checkout.

### A tool with a consequence

A tool that costs money, cannot be undone or reaches other people says so, in one complete sentence for each kind:

```ts
consequence: { costs: "The studio charges 20 euros for each cut." }
```

- The kinds are `destroys`, `reaches` and `costs`. They hold for every input. Where only one mode of a tool costs money, make that mode a tool of its own.
- On the command line the words come first, as in `voss --costs --project atlas cinema films cut`. Without them nothing starts, and the answer says why. The person can then allow, ask or forbid by these words in the harness of the agent.
- Such a tool can have `cli: true` like any other. Leave `cli` out only for what an agent has no use for, such as a login in the browser.
- In the baba, `tools.films.cut.consequence` goes into the [action](actions.md#consequences).
- What can be taken back has none, and neither has what stays on this computer and is only slow.

### Pictures, videos and pages from elsewhere

```ts
babas: { films: { title: "Films", files: ["shots", ".out/cuts"], origins: ["http://127.0.0.1:4101", "https://media.films.example"] } }
```

- `files` names folders of the project. Their pictures, sounds and videos are at `files/` and their path, as in `<img src="files/shots/harbor.png">`. Use it for many small pictures and for anything large.
- `origins` names other addresses whose pages, pictures, sounds and videos may appear. The person grants them by adding `origins` to `build:tools --grant`. The baba still sends no requests of its own.
- A tool answers with `http://127.0.0.1:<port>`, wherever the person sits. On another device Voss puts an address that works there in its place, and passes requests on to that port. It must be a text of its own in the answer, with a path after it or not. Addresses inside the served page stay as they are, so its files come from the same port or from the internet. A page that checks its own host has to accept one that ends in `.ts.net`.
- Name the exact port of a preview. `http://127.0.0.1:*` is for one that gets another port each time. It lets the baba show whatever answers at any port of this computer, and load pictures and media from there. Each such port that a tool of the baba answers with also opens on the person's other devices, except the port of Voss itself. Say so before the person grants it.
- `Page` shows a page of such an address, for example a preview that runs on this computer, and exchanges messages with it. The page keeps the origin of its server. Serve its scripts and data from the same port, and it needs no CORS header. Never answer with `Access-Control-Allow-Origin: *`, because then every site the person visits can read the answers. The server must allow the frame, so it sends no `X-Frame-Options`.
- Keep such a server at `127.0.0.1` and never at `voss.localhost`, whatever the port. Cookies ignore ports, so there it would get the one that opens Voss. Voss leaves that name out of `origins`.
- In the frame the page belongs to another site than Voss, so a cookie of its own may not arrive. Do not build its sign-in on one. Show only servers the person trusts.
- Any site can send a request to such a server, even where it cannot read the answer. Refuse one whose `Origin` is another than its own. What costs money or is private also needs a key that only this baba reads, through a tool without `cli`.
- The `ref` of `Page` sends messages and tells with `inView()` whether an app in it can answer.

## Without the framework

A page with its own `index.html` loads `/_/sdk.js` and calls `voss` directly, as [voss.d.ts](voss.d.ts) declares it. It renders after `await voss.ready` and on every `voss.frame.subscribe`, because one document serves every open view. It names each view with `voss.hud.describe({ title }, frame)`.

## State of a thread

An agent keeps JSON for its conversation at `.local/threads/<thread>/<name>.json`. A baba reads it after declaring so in its `baba.json`.

- **A window into one thread:** `{"thread":"<id>"}` in a baba under `.local/babas/`. Read with `useResource(() => voss.state("devices"), "devices")`. The answer is unknown until checked, null when absent. The baba follows the files as they change. Voss removes it along with the folder once T3 Code has deleted the thread. Take the declaration out before you keep the baba.
- **A dynamic baba:** `{"dynamic":true}` takes its composition from the thread in its URL, with `voss.state(name, thread)`. The face of a thread is one, which the voss-face skill covers.
- **Writing:** A thread ID takes up to 80 ASCII letters, digits, underscores or hyphens, a name up to 64. Publish up to 1 MiB by atomic rename.
- **Framing:** In a dynamic baba, `<Page title="Scene" url="/_/embed/atlas/editor?clip=42" />` opens a static baba or a window of this instance with its own tools. The child sends `{type:"voss:frame",url}` to the parent for changes of framing. Home and dynamic babas cannot be embedded.

## Shared facilities

These work in every baba:

- `voss.storage.get(key)` and `voss.storage.set(key, value)` hold private preferences.
- `views.json` gives Home named entry points: `[{ "title": "Art", "query": "topic=art" }]`.
- `baba.js` with a synchronous `function observe(frame, source)` returns `{ title, attention: [{ key, reason, url }] }` for pins that report a change. Its `source` is an empty-input read that names it as observer. It is never served.
