# From sessions to perspectives

**A baba is a programmed, interactive view of the world for a human.** A URL captures a framing. A skill teaches an agent how to offer it. Voss serves the application, keeps useful perspectives within reach and highlights changes. The [design](docs/DESIGN.md) defines the contracts.

## Boundaries

Keep the single Go host, browser isolation, authentication, scoped resource access and personal HUD. Keep agent tools independent of the human interface. The source of a resource owns writes, revisions and recovery. Voss owns navigation and personal browser data. People can share a URL through any channel.

Retire the session engine, per-session VM, generation counter, universal actions, snapshots and paired text/screen projections from the player. Preserve existing records through an explicit export boundary. A plain HTML application works without a build, headless function or agent.

## Delivery sequence

| Phase | Exit criterion |
| --- | --- |
| 1 · Simplification | Existing work is recoverable. A new Voss instance opens without a session database. |
| 2 · Player | A scoped link resolves to an isolated index.html with no prior visit. |
| 3 · SDK | Gestures change the URL. Back, Forward and sharing preserve a perspective. Resource access is explicit. |
| 4 · Authoring | Four complementary skills teach Voss, baba authoring, conventional UI and skill writing. A single page and a substantial editor use the same SDK. |
| 5 · Personal HUD | Pins, history and attention follow the person across clients of an instance. |
| 6 · Headless capabilities | A saved question can acquire a new answer with its tab closed. A failed refresh preserves the last observation as stale. |

## Proof in this repository

- Inspect the promptware behind this repository. Open a rule in context and share the framing.
- Explore issues and repository activity. Inspect the release and deployment workflows and actual run outcomes.
- Compose and revise private Asombro ideas. Authenticate separately, keep personal data out of Git and recover an earlier encrypted local revision.
- Open an agent-authored URL, refine the framing and reopen the copied link independently.

The UI skill carries a React 19 and TypeScript starter with Tailwind CSS 4, Radix UI, shared shadcn-style components and Lucide React. The SDK provides capabilities. Each baba owns its domain and remains free to choose its rendering stack.

## Current delivery boundary

The local `voss` target implements the six phases in this checkout. The previous binary remains a separate compatibility build so existing sessions can still be exported. The new browser has no session engine. A future release can retire the compatibility target after the remaining old documents have been converted.

The [monorepo profile](docs/design/monorepo.md) has explicit resource grants, manual observation refresh and a loopback HUD. Cross-device access requires a private connection to the same instance. The [personal installation](docs/design/installation.md) adds an agent-managed player with independently registered projects. Separate backup storage for Asombro and a standalone mobile client are outside this delivery.
