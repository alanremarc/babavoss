# Baba Voss

**Baba Voss is a personal runtime for interactive boards. A baba is a shared instrument of work for a person and their agents.** Either can start the work, carry it forward alone or join the other on the same board.

> **Design status** — This is the target architecture. The package layout, function signatures and CLI examples describe the intended contracts. The current release implements an earlier design.

## 1. Working on one board

The **screen** helps a person work on one board. The **HUD** helps them see across all their boards and decide where to turn next. A **thread** is where they can bring an agent into the work.

Consider *A morning in Madrid*, a Spanish listening lesson.

1. A teacher opens the listening baba from the HUD, creates a session and spends the morning arranging excerpts and writing exercises. Each accepted edit is saved. No agent is running.
2. The teacher asks an agent to find a different opening for the market scene. The agent reads the board, adds alternatives and shares a link to the comparison. The teacher continues editing the station scene.
3. The teacher keeps the new recording, saves an alternative for a later exercise on tone and asks the agent to finish the transcript. The board remains editable.
4. Later the library replaces a recording. The HUD shows which lesson needs attention and why. Opening the entry goes straight to the affected excerpt.

Initiative shifts without changing the address, transferring ownership or entering a different mode. An agent can also prepare the initial board and bring it into a conversation. A person can finish the entire lesson without ever sending it to a thread.

## 2. System boundary

```text
      Person ◄──────── threads and links ────────► Agent ◄── Skill
         │                                          │
        HUD                                     CLI / HTTP
    ┌────┴──────┐                                   │
 All boards   Open screen                           │
    │           └───────── views and actions ────────┘
 summaries                       │
    └────────────── Voss on a personal host
                    ├─ invokes baba.js
                    ├─ serves screen/index.html
                    ├─ persists sessions and indexes their summaries
                    └─ mediates access to external resources
```

**Serverless** describes the execution model of a baba. One Voss host runs many babas. Each supplies functions that Voss invokes on demand. A baba has no server process, listening port or database lifecycle of its own.

| Boundary | What it owns |
| --- | --- |
| Agent harness, such as T3 Code | Threads, turns, delegation and delivery of messages |
| Skill | The practice for a domain, including which boards fit the work |
| Baba | The framing of a domain, valid changes, detailed views and reasons for attention |
| Voss | Session addresses, execution, persistence, synchronization, the HUD and access to the host |
| External system | The resources it manages and the conditions under which they can change |

The person owns their agents and Voss environment. Sharing a skill, sharing access to one session and working on the same external resource are three independent relationships. For example, an issue tracker can link to two boards and track who is responsible for the lesson. Neither baba needs to know what an issue is.

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| **Baba Voss** | The system of Voss and the babas it runs. |
| **Voss** (`voss`) | The personal runtime, including its daemon, CLI and HUD. A **Voss instance** is one host serving one collection of sessions. |
| **Thread** | An addressable conversation with an agent in a harness such as T3 Code. A thread and a session have independent lifetimes. |
| **Thread link** | An association between a session and a thread. Either can have zero or more such links. |
| **Skill** | A directory rooted at `SKILL.md`. It can include references and zero or more babas. |
| **Baba** | A reusable board definition. Its headless function lives in `baba.js` and its browser entrypoint is `screen/index.html`. |
| **Session** | An addressable, resumable instance of a baba for a particular concern. **Board** is the participant's name for that instance, even while closed. |
| **Address** | A session ID or name on a particular Voss host. A link can also select a route. |
| **Route** | A perspective within a session, such as the comparison or the sources behind it. |
| **View** | What a session makes available at one route. It contains facts, offered actions and links. |
| **Screen** | The browser application for working directly on one board. |
| **HUD** | The personal view across boards on a Voss host. It also launches babas and frames the open screen. |
| **Summary** | A compact projection of a session for the HUD, including any reasons for attention and routes into the board. |
| **Attention** | An outstanding condition the baba can explain, such as a changed source that needs review. |
| **Summary revision** | The version of the summary content. It can advance when a resource changes while the session generation stays the same. |
| **Text** | An agent's projection of a view, including the available actions and their inputs. |
| **Action** | A named request to change a session, validated by the baba. |
| **Submission** | An optional, recorded answer to a particular request. A submission can refer to an earlier version of a board that remains editable. |
| **State** | The JSON the baba needs to resume this session. A **schema** identifies its shape. |
| **Generation** (`gen`) | The session's monotonically increasing version of committed state. |
| **Resource** | An independently addressable part of the world, such as a transcript, draft or Git revision. |
| **Host call** | An operation on the surrounding system mediated by Voss on behalf of a baba. |

## 4. Contracts

- [Sessions and babas](design/sessions-and-babas.md) — entrypoints, function contract and board lifetime
- [HUD and threads](design/hud-and-threads.md) — attention across boards, mobile access and optional T3 Code integration
- [Surfaces and protocol](design/surfaces-and-protocol.md) — direct work, concurrent participation and optional submissions
- [External resources and host calls](design/host-and-audit.md) — authority, concurrent edits and audit
- [Code and storage](design/code-and-storage.md) — skill packaging, discovery, execution and durable records
