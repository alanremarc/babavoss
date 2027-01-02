# Baba Voss

**A skill gives people and agents shared tools for working on the same resources.** The person gets a specialized web application called a *baba*. The agent gets a command line and a skill that explains the work. Voss connects both to one tool implementation and records what happened.

This is the **target design**. The [current player](design/monorepo.md) hosts babas, runs typed tools and exposes scoped invocation history through Diagnostics. Process supervision and optional MCP access remain proposals.

## 1. One piece of work

An editor asks an agent in T3 Code for a preview of clip 42. The agent reads the media skill, requests a preview and sends a link.

```text
/atlas/editor?clip=42&at=12.5
```

The editor opens the clip at 12.5 seconds, plays it, adjusts the cut and saves a new revision. The editor can work for an hour without another agent turn. Later, the agent reads that revision through the same tools. Neither needs the other's running application.

The clip and its edit history live in the media library. The URL says where to look. A preview process can come and go without changing either. If preview generation fails, the editor and agent can inspect the same invocation in Diagnostics.

## 2. System boundary

```text
       Person  ←──── conversation and links ────→  Agent
          │                  T3 Code                 │
      Baba in Voss                              Skill knowledge
          │                                          │
      Browser SDK                             CLI · optional MCP
          └───────────────────┬──────────────────────┘
                              ▼
                Voss resolves and authorizes
                    a typed invocation ─────────→ Audit
                              │                     │
                              ▼                     ▼
                       Tool implementation     Diagnostics
                              │                 baba and CLI
                              ▼
                Files · services · local programs
```

T3 Code is one example of a harness. The harness owns the conversation and agent continuity. Voss belongs to the person. The work can be shared across people, tools and systems. A unit of work may span an entire library or a single edit. It needs no corresponding session record in Voss.

A skill can distribute knowledge, tools and babas together. One tool can serve several babas. One baba can compose tools from several skills. An agent can invoke a tool without opening a browser. A static baba needs no tool at all.

The feedback loop runs through the skill. Diagnostics can reveal a repeated failure, the affected version and the operation that produced it. A person or agent can change the tool or its instructions and compare later outcomes.

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| **Skill** | A directory rooted at `SKILL.md`. It carries domain knowledge and can include tools and babas. |
| **Package** | The installed folder of a skill, or of babas alone, as Voss reads it. Its name comes first in the names of its tools. Its tools share one version, and a grant names that version. |
| **Tool** | A named operation with a typed contract and an implementation. The contract describes inputs, results and the meaning of success. |
| **Consequence** | What a tool does that its caller must know first: it costs money, cannot be undone or reaches other people. The tool declares it. A command has to name it, and the action of a baba that carries it shows it and asks first. |
| **Invocation** | One attempt by a caller to use a tool in a scope. A longer operation may span many invocations. |
| **Resource** | Something the work refers to or changes. Its owning system defines its identity, revisions and recovery. |
| **Baba** | A human-facing web application. Its entrypoint is `main.tsx`, which Voss compiles, or a ready `index.html`. |
| **Static baba** | An application whose code owns the composition, usually tracked with its project. It can show live data. |
| **Dynamic baba** | An application whose composition comes from the state of a thread, such as its face. |
| **Thread state** | The JSON documents an agent keeps for one conversation, in a folder of the project named by the ID of the thread. Babas read them, and they end with the thread. |
| **Window** | A local baba that belongs to one thread, reads its state and is removed with it. |
| **Framework** | The components, hooks and theme that Voss serves to every compiled baba under the name `voss`. |
| **Page layout** | The arrangement of a whole baba into named **slots**, such as `Studio`. It owns their widths and how they take turns in a narrow place. |
| **Slot layout** | What fills one slot, such as `Outline` in the side. It sets the size and the look of the parts inside it. |
| **Action** | One thing the person can do to an object in a baba, declared once for its menu, button, key and the search. |
| **Notice** | A short message in the corner of the work, for a long job, a lasting problem or a way back. |
| **Framing** | The choice of perspective encoded in a URL. The decoded fields form a **frame**. A **view** is what the baba presents for that frame. |
| **Pin** | A URL the person keeps under a name of their own. It outlives the tab and an unavailable target. |
| **Observation** | What a view reports about itself: a title, and the conditions that need attention. The open baba describes it, or a read-only **observer** reads it for a pin. |
| **Voss** | The personal environment that hosts babas, exposes tools and records invocations. The **host** mediates access. The **HUD** provides navigation. |
| **Registry** | The mapping from names to installed code. A **scope** selects a personal collection or registered **project**, optionally a Git **worktree**. |
| **Grant** | Authority for a caller to access a particular operation or resource within a boundary. A browser grant admits a browser profile to an instance at one exact origin. |
| **Device** | A computer or phone that is signed in to the person's Tailscale account. Each one opens the same instance at one **tailnet address**, in a browser or from a command line. |
| **Audit** | The record of observed invocations and their outcomes. **Diagnostics** makes that evidence available to authorized people and agents. |
| **Thread** | One conversation with an agent, in whichever harness ran it. Its harness owns the record. |
| **Problem** | Failures of the same kind, gathered with their days and their threads or invocations. |
| **Note** | Feedback an agent leaves about working in a project. It stays open until somebody has dealt with it. |

## 4. Contracts

| Question | Contract |
| --- | --- |
| What travels together? | [Skill structure and discovery](design/skills.md) |
| What does each client call? | [Typed tools and generated interfaces](design/tools.md) |
| What can run, and for how long? | [Execution and authority](design/execution.md) |
| What can we learn from a failure? | [Audit and diagnostics](design/diagnostics.md) |
| What can a link reconstruct? | [Babas, framing and the SDK](design/babas-and-sdk.md) |
| What stays open or saved? | [Home and the HUD](design/hud.md) |
| What exists in this checkout? | [Monorepo profile](design/monorepo.md) |
| What lives on the machine? | [Personal installation](design/installation.md) |
