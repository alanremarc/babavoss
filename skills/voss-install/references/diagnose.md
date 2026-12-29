# Diagnose

Run `bash scripts/manage.sh diagnose`. Check the reported directory, executable version, login service and HTTP response. Use `~/.local/bin/voss list` to see registered views. An unavailable project can be reattached by removing its scope and adding the intended folder.

Linux uses `systemctl --user status voss.service`. macOS uses `launchctl print gui/$(id -u)/org.babavoss.voss`. Inspect logs locally and keep secrets out of reports. Resolve conflicts without stopping unrelated processes. Run `bash scripts/manage.sh restart` for an installed service that needs restarting. Never disable browser approval.
