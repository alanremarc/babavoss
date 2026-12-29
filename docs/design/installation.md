[System design](../DESIGN.md)

# Personal installation

An installed Voss instance belongs to one desktop user. The installation skill selects a standalone Voss binary by operating system and CPU architecture. Its SHA-256 digest comes from the same GitHub release. The digest checks download integrity. Trust in the publisher still depends on the release channel.

The binary carries the HUD, SDK, installation skill, navigation skill and authoring skills including a browser-ready starter. A user-level launcher selects the installed instance independently of the caller’s working directory. Running a checkout directly keeps the [monorepo profile](monorepo.md).

| Host | Personal directory | Process supervisor |
| --- | --- | --- |
| Linux | `$XDG_DATA_HOME/voss`, defaulting to `~/.local/share/voss` | systemd user service for the desktop session |
| macOS | `~/Library/Application Support/Voss` | LaunchAgent in the user’s GUI session |

The launcher, service definition and agent skill links refer to one installed version. The supervisor starts Voss at login and restarts it after a failure. The listener binds to loopback. A health check matches the responding process to the supervisor and checks the protected API without obtaining a browser grant. Only the person can approve browser access.

## Registry

The personal directory contains `skills/<package>/babas/<name>/` and `projects/<scope>` links to explicitly registered folders. Each folder supplies applications under `skills/` and `examples/`. The URL uses the registered scope. `personal`, `settings` and the checkout’s `project` scope are reserved. A missing folder leaves its URLs unresolved. Registration confers no checkout-specific resource grants.

Home registration uses the same link format. A native folder chooser selects a directory, including one without any babas. The name consists of lowercase ASCII letters and digits separated by single hyphens. An existing name or link cannot be overwritten. Confirmation adds the link and its discovered babas to the running registry without restarting the service. Installed babas retain their asset handles.

Git is optional. For a registered Git root the directory lists the branch or detached revision and its other available worktrees, including checkouts outside that folder. The registry lists names and keys. The authenticated HUD can request the resolved local path of one selected project or worktree separately. Worktree discovery does not install code or grant additional applications access. `voss list` includes the Home links for linked worktrees and the scoped addresses of checkout-specific babas.

## Lifecycle

Installation stages the verified binary and its matching skills before activation. Updating switches the runtime and checks the supervised process. A failed activation restores the prior installation. Reinstalling the same release leaves a healthy instance running.

The managed runtime lives under `runtime/` in the personal directory. Removing the installation detaches the service, launcher and managed skill links. Personal babas, project registrations, browser grants, pins, preferences and resource data outlive the runtime. The legacy session installation has its own lifecycle.

## Release status

The bundled Baba Voss application reads the running binary's version independently of network availability. Checkout builds carry the package version with `+dev` metadata. Opening Settings or refreshing its status requests the latest public release of `alanremarc/babavoss` from GitHub through the host. The request contains no personal records or browser credentials.

A newer stable version with a matching `voss-<os>-<arch>` binary and `checksums.txt` offers a link to the release. A legacy-only release cannot supply a player update. An offline or failed check leaves the version visible and the update status unknown. The check performs no download of binaries or installation.

## Optional local HTTPS

The default endpoint stays on IPv4 loopback at `http://127.0.0.1:7788`. An optional second listener serves the same HUD, registry, pins and resources from the same process. Its default address is `https://voss.localhost:8443`. One DNS label under `.localhost` and a distinct port identify the HTTPS endpoint. Port 443 has no explicit port in the URL. Both listeners bind to `127.0.0.1` regardless of name resolution. For port 443, an optional `https/listen-port` file selects an unprivileged loopback port behind a local TCP forwarder. The forwarder passes the encrypted stream unchanged. Voss still validates the original host and TLS name and advertises the portless URL.

The personal directory’s `https/` folder holds an `address` file containing the host and port, a PEM server chain in `cert.pem` and a private leaf key in `key.pem`. The process checks the name, validity period and key pair at startup. The installer checks the certificate through the normal TLS client trust store and matches both endpoints to the supervisor PID. A failed switch restores the prior configuration. Expired certificates or unavailable ports leave the original HTTP service reachable and fail HTTPS diagnosis. Disabling HTTPS removes the managed copy. Certificate authority keys stay outside Voss.

When enabled, the launcher and installed skill advertise HTTPS. Framing URLs stored in the instance remain relative. An origin has its own browser grant, cookie and application asset handles. Each listener checks its exact host and origin and uses its own scheme in the iframe policy. HTTPS cookies are Secure, HttpOnly, SameSite Strict and host-only. Changing the host or port requires separate browser approval. A grant on one origin cannot be used on the other. The desktop admits one pending request across both listeners.
