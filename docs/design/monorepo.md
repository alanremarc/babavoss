[System design](../DESIGN.md)

# Monorepo profile

The `voss` command runs a single-person instance. It binds to loopback. The owner authorizes a browser profile through a native desktop dialog. A sandboxed document receives a dedicated message channel. A navigation retires the channel and a different application gets a new identity.

The `project` scope resolves `skills` and `examples` in the selected checkout. The `personal` scope resolves `skills` inside the private data directory. An application consists of `index.html`, optional public files in `assets/` and an optional private `baba.js`. The authenticated iframe loads browser assets through an instance-local, application-specific path. Only the public assets below that path support credential-free module loads. It conveys no API access. An observation evaluates `observe(frame, source)` in a fresh QuickJS context. Only an explicit refresh invokes it. Each source is bound to an installed name and directory by the host.

| Example | Resource boundary |
| --- | --- |
| Promptware | Markdown files tracked in the repository's instruction and skill directories |
| GitHub | Bounded samples of issues, commits and repository metadata for alanremarc/babavoss |
| Deployment | Workflow definitions and run history for that repository, without dispatch or release privileges |
| Asombro | An encrypted document in the local private directory. The host checks the previous revision and retains encrypted revisions for recovery. The passphrase, note contents and search terms stay in the document's browser context. |

The instance stores personal metadata separately from these resources. A bookmark holds a URL, title and collection. An observation attaches to that URL. The identity of a thread association includes the local T3 project and framing. Only the authenticated HUD can request a send. The local T3 command supplies the transport.

The prior `babavoss` command remains a separate migration tool for existing installations. Its database, runtime and credentials are outside the new player's address space.

## Browser grants

The HUD can load before a browser has access. Opening a URL alone never raises a prompt. **Request access** starts a same-origin request with a six-digit comparison number. The page and the native dialog display that number. The number identifies the request and carries no authority. Only the dialog supplies a decision. A single request can be pending at a time for up to one minute.

| Decision | Browser | Host |
| --- | --- | --- |
| Allow once | Session cookie shared by tabs in this profile | In-memory grant valid until Lock or host restart |
| Always allow | Persistent cookie for up to one year | A digest and expiry survive host restarts in the instance database |
| Deny, dismiss, cancel, timeout or dialog failure | No new cookie | No new grant |

A successful request receives a fresh HttpOnly, SameSite=Strict cookie. The API and application documents check the grant. **Lock** revokes the presenting browser's grant and expires its cookie. Other profiles retain their own grants. The access token remains available for headless operation and recovery. Using it in the HUD grants temporary access. Browser approval leaves application capabilities and the Asombro passphrase unchanged.

## Local controls

An application can report pending edits with `voss.hud.dirty(boolean)`. The HUD requests the browser's unsaved-changes warning during navigation. Locking Voss clears the visible document and signs out other open tabs on the same origin. Reopening a private notebook requires its passphrase again.

The T3 panel captures the frame when opened. It can remember an existing project conversation without sending a message. The activity indicator reflects the last successful project thread listing. A failed listing leaves the association intact. Only the composer sends, and a conversation is never selected by a URL parameter.
