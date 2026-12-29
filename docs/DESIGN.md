# Baba Voss

**A baba is a programmed, interactive view of the world for a human.** Its author defines what a person can see and do. A URL selects one perspective. A skill gives an agent the vocabulary to offer that perspective at the right moment.

**Voss is a personal browser for these views.** It serves babas and the browser SDK, keeps useful perspectives within reach and highlights changes that deserve attention.

> **Design status** — This document and the linked contracts describe the target system. The released software uses an earlier architecture. URLs, SDK calls and package layouts below are proposed interfaces.

## 1. A question worth keeping

An editor asks an agent which articles in the *Atlas* library are losing readers. The agent knows the library's tools and the URL language of its explorer baba. Part of the answer is a link.

```text
https://voss.example/personal/explorer?library=atlas&trend=falling
```

The editor opens a chart of declining readership across the whole library. She narrows it to education, selects two articles and asks the agent, *What changed for these two?* She copies the URL from the HUD and shares it with her question.

```text
https://voss.example/personal/explorer?library=atlas&trend=falling&topic=education&selected=12&selected=47
```

The agent can read the source data with its own tools. The editor can open article 12 in a second baba, spend the afternoon rewriting it and save the draft directly to the library. Neither participant needs to wait for the other to take a turn.

Next month the editor opens the first link again. The question is the same. The articles can be different.

## 2. System boundary

```text
       Person ◄──── conversation and URLs ────► Agent ◄── Skill
          │                                       │
     Voss HUD ◄── SDK ──► Baba                Agent tools
                           │                      │
                       Voss host                  │
                           └──── Resources ───────┘
```

A person owns their Voss environment and their agents. The work can be shared. One piece of work can involve many resources and babas. Two unrelated concerns can involve the same article. Voss requires no common work record to connect them.

| What persists | Where it lives |
| --- | --- |
| The articles, edits, decisions and their history | Resources in the systems that own the work |
| A choice of scope, filters, comparison and focus | The URL |
| The instrument and the vocabulary for addressing it | The baba and any accompanying skill |
| Pins, visits, attention signals and preferences | The person's Voss instance |
| Conversation, instructions and agent continuity | The agent harness |

Opening a URL requires no prior visit or saved session. Closing the last tab can discard the entire running application. The same URL, compatible code and access to the same sources are sufficient to ask the question again.

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| **Baba Voss** | Voss and the babas it serves. |
| **Voss** | The personal environment that resolves URLs, hosts babas and supplies shared browser capabilities. A **Voss instance** serves one personal collection. |
| **Baba** | A web application with an `index.html` entrypoint. It defines what a person can perceive and do in a domain. |
| **Resource** | An addressable part of the world, such as a library, article, draft or saved query. Its source defines its identity and history. |
| **Framing** | The choices encoded in a baba URL that determine how to encounter resources. The SDK calls these values the **frame**. |
| **View** | What a baba presents for a framing. A **named view** is a framing the baba makes available directly in Home. |
| **Reframing** | Changing the perspective, within one baba or by opening another. |
| **Meta-framing** | Examining and organizing the perspectives themselves, such as deciding which questions to keep in the HUD. |
| **Skill** | A directory rooted at `SKILL.md` that gives an agent domain knowledge, including the meaning of baba URLs. It can contain zero or more babas. |
| **Project** | A registered directory, with or without Git. Its default checkout is the registered directory itself. |
| **Worktree** | Another checkout of the project's Git repository. The registry identifies the checkout independently of its current branch. |
| **Registry** | The mapping from a scope, package and baba name to an installed application. A **scope** identifies a personal or project collection. A **package** groups applications under a common name. |
| **SDK** | The browser interface Voss serves to each baba. |
| **Host** | The part of Voss that mediates access to the surrounding system and can run optional functions from `baba.js`. |
| **HUD** | The personal interface for navigating, saving and comparing framings across work. |
| **Browser grant** | Permission for one browser profile to use a Voss instance, approved on the host desktop. |
| **Pin** | A framing URL kept in the HUD under a personal name. |
| **Attention signal** | An observed condition, a reason it matters and a URL at which to examine it. |

## 4. Contracts

- [Framing and URLs](design/framing.md) — identity, navigation, live questions and fixed evidence
- [Babas and the SDK](design/babas-and-sdk.md) — packaging, browser lifecycle and the interface served by Voss
- [Resources and the host](design/resources-and-host.md) — persistence, competing edits, authority and optional headless execution
- [Object map](design/objects.md) — object identity, relationships, attributes and actions
- [HUD](design/hud.md) — the open stack, navigation, personal attention and cross-device access
- [Personal installation](design/installation.md) — release assets, desktop startup and registered projects
- [Monorepo profile](design/monorepo.md) — browser grants, bundled examples and migration boundary
