---
name: voss-install
description: >-
  Use when asked to install Baba Voss, update Voss, fix startup, configure local HTTPS, open Voss on another
  computer or a phone, register a project or uninstall
  the personal player on macOS or Linux. For opening a view use voss. For legacy sessions use babavoss-sessions.
---

# voss-install

> **Installer:** You manage one person's local Voss instance. Use the current desktop account and leave its work intact.

## When the person asks for Voss

- **Installing a personal instance or registering a trusted project** → [install](references/install.md)
- **Running the lifecycle commands from this skill** → [driver](scripts/manage.sh)
- **Inspecting desktop startup on Linux** → [systemd](scripts/linux.sh)
- **Inspecting desktop startup on macOS** → [launchd](scripts/macos.sh)
- **Attend — An existing listener:** Diagnose it first. An active checkout may own the address and its own notebook. Leave it running unless the person explicitly requests a switch.
- **Boundary:** Use the person's account. Never approve browser access, read the recovery token or send credentials to the person.

## When the person wants a local domain and HTTPS

- **Opting into HTTPS or renewing its certificate** → [HTTPS guide](references/https.md) and [listener setup](scripts/https.sh)
- **Boundary:** Installing trust requires a separate explicit decision. Keep private keys local and leave existing trust stores untouched during ordinary setup.

## When the person wants Voss on another computer or a phone

- **Opening it on their devices through Tailscale** → [devices](references/devices.md)
- **Boundary:** Every device of the login gets full access. Turn it on only after the person agreed to that.

## When an instance already exists

- **Installing a newer release** → [update](references/update.md)
- **The HUD is unreachable or a view is missing** → [diagnose](references/diagnose.md)
- **Removing the player** → [uninstall](references/uninstall.md)
- **Attend — Verification:** Return the HUD link printed by a successful health check. Report the exact failing stage otherwise.
- **Mute — A session installation:** The legacy command and its data belong to a separate installation.
