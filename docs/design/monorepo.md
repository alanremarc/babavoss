[System design](../DESIGN.md)

# Monorepo profile

The `voss` command runs a single-person instance. It binds to loopback. The checkout supports the same [optional HTTPS endpoint](installation.md#optional-local-https) in its own private data directory. The owner authorizes a browser profile through a native desktop dialog. A sandboxed document receives a dedicated message channel. Each application has its own identity and channel.

The `project` scope resolves `skills` and `examples` in the selected checkout. The `personal` scope resolves `skills` inside the private data directory. An application consists of `index.html`, optional public files in `assets/`, an optional `views.json` and an optional private `baba.js`. The authenticated iframe loads browser assets through an instance-local, application-specific path. Only the public assets below that path support credential-free module loads. It conveys no API access. An observation evaluates `observe(frame, source)` in a fresh QuickJS context. Only an explicit refresh invokes it. Each source is bound to an installed name and directory by the host.

| Example | Resource boundary |
| --- | --- |
| Promptware | Markdown files tracked in the repository's instruction and skill directories, plus baba names, IDs and paths in this checkout |
| GitHub | Bounded samples of issues, commits and repository metadata for alanremarc/babavoss |
| Deployment | Workflow definitions and run history for that repository, without dispatch or release privileges |
| Asombro | An encrypted document in the local private directory. The host checks the previous revision and retains encrypted revisions for recovery. The passphrase, note contents and search terms stay in the document's browser context. |

The instance stores personal metadata separately from these resources. A pin holds a URL and title. Existing bookmark records supply pins. Earlier collection names have no effect on navigation. An observation attaches to that URL. The library exposes only bookmarks, visits, observations, seen observations and stale results. Other records remain private to the store.

The prior `babavoss` command remains a separate migration tool for existing installations. Its database, runtime and credentials are outside the new player's address space.

The checkout also reads explicit [project registrations](installation.md#registry) in its private directory. The checkout directory name (or `project` when the name is reserved or is not a valid slug) identifies the built-in project in Home and takes precedence over a registration with that name. Each other registered project keeps its own scope and has no access to the checkout’s resource operations.

The authenticated registry lists the registration name or checkout folder name for project babas and each baba's directory relative to the project or personal data folder. Home distinguishes babas with the same name by location. Neither a full machine path nor an asset URL is needed to address the view.

The Deployment baba reads a sample of the latest 50 workflow runs on GitHub. Its default is the latest Release run in that sample. Stage and outcome narrow the sample. An explicit `run` selects one GitHub run by ID within those filters. A missing run leaves that selection unresolved until the person changes it.

## Promptware

Promptware is checkout-specific. Its trusted assets and observer come from the registered directory. The host resolves a worktree key through Git for tracked Markdown reads. A missing checkout fails the read. The other project babas remain project-wide.

A single rail lists project instructions and skills by name. Only the current skill reveals its local instructions and references. The skill directory determines membership, including for a reference opened by URL. The toolbar opens the outline on demand.

The `skillBabas` read groups the checkout’s registered babas by the relative path of their owning SKILL.md. Each entry supplies the ID used for the HUD mark, title and default view path. Personal babas, other projects and asset handles are absent. A skill name opens the document. Each mark beside it opens that baba’s default view.

The default view reads the checkout’s AGENTS.md or the first matching file. `type` selects AGENTS.md, SKILL.md or ref. `q` matches a literal substring of the path or contents without regard to case. A requested `file` outside the result remains unresolved. Search and the HUD’s named views list matching documents with their skill names. Opening a result or following a reference clears the filters and reveals its place in the rail.

The reader renders Markdown, with skill metadata separate from the body. The outline points to the original one-based heading lines. `line` alone opens the source at that line. `mode=read` opens the corresponding passage and `mode=source` opens the numbered text. A search defaults to source to expose literal matches. Missing lines stay marked as unavailable. Refresh reads the current working tree, so the text at a line can change.

## Browser grants

The HUD can load before a browser has access. Opening a URL alone never raises a prompt. **Request access** starts a same-origin request with a six-digit comparison number. The page and the native dialog display that number. The number identifies the request and carries no authority. Only the dialog supplies a decision. A single request can be pending at a time for up to one minute.

| Decision | Browser | Host |
| --- | --- | --- |
| Allow once | Session cookie shared by tabs in this profile | In-memory grant valid until Lock or host restart |
| Always allow | Persistent cookie for up to one year | A digest and expiry survive host restarts in the instance database |
| Deny, dismiss, cancel, timeout or dialog failure | No new cookie | No new grant |

A successful request receives a fresh HttpOnly, SameSite=Strict cookie. The API and application documents check the grant. **Lock** revokes the presenting browser's grant and expires its cookie. Other profiles retain their own grants. The access token remains available for headless operation and recovery. Using it in the HUD grants temporary access. Browser approval leaves application capabilities and the Asombro passphrase unchanged.

## Browser assets

The player build bundles the React HUD and SDK, embeds the local Inter font and builds browser assets for the project babas. The earlier HUD and the player use the same Tailwind theme and component sources. Each baba owns its own browser bundle. The HUD and the optional `/_/ui.css` share a neutral palette with the earlier HUD. The font endpoint also serves isolated baba documents. No font or icon requests leave the instance. Each HUD document has a fresh style nonce. Its content security policy accepts local stylesheets and the styles generated by the dialog components with that nonce. The application iframe retains its own policy.

## Navigation and reuse

The host marks the bundled Home baba and the three read-only repository babas for reuse. The HUD mounts each on its first visit in a tab. Subsequent visits use the same document. Only the active document receives framing updates or can initiate operations. An inactive document stays hidden and inert. Returning to it delivers the new framing and allows older observations to refresh in place. These documents last until the HUD closes, reloads or loses access.

Other applications, including the private notebook, use normal document navigation. Pending edits retain the browser’s leave warning. Locking the HUD discards every document. A modified click opens a separate browser context with its own lifetime.

## Local controls

An application can report pending edits with `voss.hud.dirty(boolean)`. The HUD requests the browser's unsaved-changes warning during navigation. Locking Voss clears the visible document and signs out other open tabs on the same origin. Reopening a private notebook requires its passphrase again.

## Repository views

Repository pulse defaults to issues. `tab=commits` selects commit activity. An optional `commit` is a full revision, `author` identifies the contributor, and `day` selects a UTC date. The issue view accepts `state`, `issue` and an exact `label`. Both accept `q`. The chart covers 28 UTC days within the latest 100 commits. A day outside the sample is distinct from a measured zero. The observation uses the same source and filters as the selected view.

The Deployment view also accepts `commit`. It filters runs by exact head revision before narrowing by workflow, outcome and run ID. Opening a commit from a run selects that revision in Repository pulse. Opening runs from a commit selects all matching workflows by default. Local workflow definitions remain available independently of GitHub responses. Neither view changes GitHub.
