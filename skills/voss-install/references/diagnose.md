# Diagnose

Run `bash scripts/manage.sh diagnose`. Check the reported directory, executable version, login service and HTTP response. The health check asks `127.0.0.1`, and the person opens `voss.localhost`. If the check passes and the page does not open, the browser does not know that name: try another browser. An entry in the hosts file also helps, but changes the system, so ask the person first. Voss does not start while another program holds its port at `127.0.0.1` or `[::1]`, and its log says which. Use `~/.local/bin/voss list` to see registered views. An unavailable project can be reattached by removing its scope and adding the intended folder.

Linux uses `systemctl --user status voss.service`. macOS uses `launchctl print gui/$(id -u)/org.babavoss.voss`. Inspect logs locally and keep secrets out of reports. Resolve conflicts without stopping unrelated processes. Run `bash scripts/manage.sh restart` for an installed service that needs restarting. Never disable browser approval.
