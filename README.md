# Baba Voss

**Father of skills** — build precise, efficient agent skills that keep steering and judgment in your hands.

A Baba Voss **skill** pairs a small **program** (its state and rules) with an optional browser **screen**:
- **Shared interface:** `babavoss` runs **sessions** of the program and saves every accepted change. You see, steer, and decide on screen; one or more agents read and act on the same session as text.
- **Full auditability:** Every read, action, refusal, host call, and friction note is recorded—so you and your agents can diagnose where a skill stumbled and sharpen it over time.

## Start

Paste this into your coding agent:

```text
Install Baba Voss (`curl -fsSL https://babavoss.org/install.sh | sh` and
`npx skills add alanremarc/babavoss -g --skill babavoss skill-writer`),
then read the babavoss skill.
```

Then ask it to build a skill for a workflow you want to steer, or to start a session.

---

[babavoss.org](https://babavoss.org) · Skills: [babavoss](skills/babavoss/SKILL.md), [skill-writer](skills/skill-writer/SKILL.md) · [Example](examples/canvas) · [Design](docs/DESIGN.md) · [Changelog](CHANGELOG.md) · Apache 2.0
