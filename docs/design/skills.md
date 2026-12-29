[Baba Voss](../DESIGN.md) / Target design

# Skill structure and discovery

The directory is the unit of distribution. Each part has a different reader.

```text
media/
├── SKILL.md
├── tools/
│   ├── preview.ts
│   ├── preview-service.ts
│   └── timeline.ts
└── babas/
    ├── editor/
    │   ├── index.html
    │   ├── views.json
    │   └── assets/
    └── monitor/
        └── index.html
```

| Part | Reader | Contribution |
| --- | --- | --- |
| `SKILL.md` and references | Agent | Domain vocabulary, judgment, failure recovery and useful framing URLs |
| `tools/` | Voss | Typed operations and their implementations |
| `babas/` | Person, through a browser | Interfaces for sustained work and focused inspection |

A knowledge-only skill works from its files. A tool can run without a baba. A baba can read public data or use an existing service without shipping a tool. Independent applications can also occupy a registered baba directory without agent instructions.

## Names and scope

The registry distinguishes the installed package, the operation or baba within it, and the resource scope of a call. In the example the package is `media`, the tool is `media.preview.ensure` and the baba is `editor`.

| Reference | Resolution |
| --- | --- |
| `/atlas/editor?clip=42` | The editor registered in project Atlas, focused on clip 42 |
| `media.preview.ensure` in Atlas | The preview operation bound to Atlas and its authorized media library |
| `/atlas@rough-cut/editor?clip=42` | A checkout-specific editor if the installation supports that worktree |

The URL omits the package name. Baba names are unique within a scope. Tool names include their package. Ambiguous bindings fail resolution. A missing project, checkout or tool never silently falls back to another installation.

The host binds a call to a particular installation and code version. The browser's current project comes from the resolved route. The CLI can name the scope explicitly. The host process's working directory supplies no implicit access to a project.

## Discovery and trust

Discovery reads public descriptions, entrypoints and tool contracts. Listing a project does not execute its tool implementations. A typed source declaration can produce static metadata at build time. The metadata and implementation belong to the same version.

A project registration makes names discoverable. Execution depends on a separate [trust and grant decision](execution.md#authority). Changing a worktree selection changes the resource scope only where supported. It cannot replace trusted executable code with a file from that checkout.

A tool description is available to authorized clients on demand. The agent can start with the skill's vocabulary and inspect just the relevant command. Installing a skill creates no obligation to advertise every operation to every harness.
