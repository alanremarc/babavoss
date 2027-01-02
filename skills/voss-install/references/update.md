# Update

Run `bash scripts/manage.sh diagnose` then `bash scripts/manage.sh update` from the installed skill. The default is the latest GitHub release. Use `VOSS_VERSION=vX.Y.Z` for a specific release. A release must include the Voss binary and matching checksums. Never substitute the legacy binary.

The previous runtime remains available until the new process passes its health check. A failed activation attempts to restore the previous runtime. Check the result with diagnose. An actual restart ends temporary grants. Personal data stays in place.

## From 0.100.0 or earlier

Run `update` twice. The first one still uses the earlier installer, which does not know the `voss-face` skill. The second one links it and restarts nothing. Until then diagnose reports `Missing skill voss-face`.

## From 0.99.0

Version 0.99.0 was at `http://127.0.0.1:<port>`, and later ones are at `http://voss.localhost:<port>`. Before that update, tell the person to save what is open: drafts and the list of open babas stay behind in the tab. Afterwards each browser asks for access once more, and older links lead to the new address. The installer of 0.99.0 still prints the old one, so give the person the address from `~/.local/bin/voss origin`. HTTPS and the address for other devices stay as they are.
