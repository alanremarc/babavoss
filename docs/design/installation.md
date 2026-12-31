[Baba Voss](../DESIGN.md) / Current player

# Personal installation

One desktop account owns the running Voss instance, its registry and personal data. The installed launcher selects that instance independently of the caller's working directory. Running a checkout directly selects the [monorepo profile](monorepo.md).

| Platform | Personal data directory | Supervisor at login |
| --- | --- | --- |
| Linux | `$XDG_DATA_HOME/voss` or `~/.local/share/voss` | systemd user service |
| macOS | `~/Library/Application Support/Voss` | LaunchAgent in the graphical session |

The desktop supervisor manages Voss itself. The proposed [tool process supervision](execution.md#process-lifetime) is a separate facility.

## Registry

The instance discovers personal applications under `skills/<package>/babas/<name>/`. Links in `projects/<scope>` identify registered directories. Each contributes packages under `skills/`, `.agents/skills/` and `examples/`. The URL uses the registration name. A missing directory leaves its links unresolved.

Registration names contain lowercase ASCII letters and digits separated by single hyphens. The names `personal`, `project` and `settings` are reserved. Registration never overwrites an existing name. Home can add a folder with no babas. Adding a project updates the running registry while preserving existing document handles.

Git is optional. For a registered Git root, Home lists the current branch or detached revision and available linked worktrees. A worktree key identifies the checkout independently of branch changes. Code comes from the registered installation. Only checkout-aware operations resolve their inputs against a linked tree.

## Browser access

Opening a URL can display the access page. A deliberate request creates one pending comparison number for up to a minute. The native desktop dialog and page show the same six digits. The number correlates the request. The desktop supplies the decision.

| Decision | Browser state | Host state |
| --- | --- | --- |
| Allow once | Session cookie shared by tabs | In-memory grant until lock or host restart |
| Always allow | Persistent cookie for up to a year | Stored digest and expiry |
| Denial, cancellation, timeout or dialog failure | No new cookie | No new grant |

A successful request issues an HttpOnly, SameSite Strict cookie. A local recovery token can also establish temporary access. Lock revokes the presenting grant, expires its cookie and signals tabs on that origin. Other profiles retain their own grants. The browser grant leaves resource permissions and notebook encryption unchanged.

## Optional local HTTPS

The default endpoint is `http://127.0.0.1:7788`. An optional second listener serves the same instance, normally at `https://voss.localhost:8443`. Both bind to IPv4 loopback. Port 443 permits a portless URL. A local TCP forwarder can carry the encrypted stream to the unprivileged port in `https/listen-port`.

The private `https/` directory contains `address`, `cert.pem` and `key.pem`. Voss checks the requested name, validity and key pair. Certificate trust is external to Voss. A failed HTTPS startup leaves the HTTP endpoint available. The launcher, `voss origin` and `voss list` prefer a valid configured HTTPS address.

Each origin checks its own host and origin headers and has separate grants, cookies and asset handles. HTTPS cookies are Secure and host-only. Changing origin requires separate browser authorization. Both endpoints share the desktop's pending request slot. Relative pins resolve against the active origin.

## Other devices

One instance serves every device of its person. With the tailnet address on, Voss is also reachable at `https://<machine>.<tailnet>.ts.net`, on the machine it runs on too, so one link opens the same view everywhere. The `tailnet` file in the data directory turns it on and holds its port. `voss origin` and `voss list` then prefer this address. The loopback addresses keep working as before.

```text
Browser ────────────┐
                    ├─ https, tailnet only ─→ tailscaled ─ loopback ─→ Voss ─→ HUD, babas, tools
voss --at <machine> ┘                         names the caller          └────→ a preview on 127.0.0.1:<port>
```

| Question | Contract |
| --- | --- |
| Who gets in? | Tailscale names the login behind each request, and replaces a name that the request brought itself. The login that owns the machine is admitted, with everything a local browser may do. Any other login, and a tagged machine, is refused. |
| What does it replace? | The desktop dialog, the comparison number, the cookie and Lock. A device leaves by being removed from the tailnet. |
| What can a device do? | Open every page in a browser, and run every tool of the command line. |
| Who can reach it? | Devices of the tailnet. Nothing is published to the internet. The name of the machine appears in the public log of its certificate. |
| How long does it last? | Voss holds each address open as a foreground `tailscale serve`. It ends with Voss and leaves no configuration behind. Voss opens it again after Tailscale was away. |

A tool answers with the loopback address of a preview, whoever asks. For a device, Voss replaces it in the answer when it is the start of a text and the package may show that address through `origins`. The replacement has the same port at the tailnet address. Voss passes its requests on to the preview, which sees its own loopback host and origin. Pictures, sounds, videos, pages and web sockets take the same way.

A command line reaches the instance of another machine with `voss --at <machine>`. The machine is named as Tailscale names it, with a port when the tailnet address has one. The device sends the words of the command. The instance runs them as its own command line does, and returns what that prints or how it failed. It takes the commands of tools and their help. The commands that manage an instance, such as `list` and `tailnet`, stay on its own machine. A device therefore needs the program and Tailscale, and no instance of its own. Help, [consequences](tools.md#consequences), scope and the recorded invocation are those of the instance that ran the command. Its history names the caller a device.

Only a program sends commands. A request that a page made is refused, so no site that the person visits can start one. A loopback address in the answer to a command stays as the tool gave it.

With the tailnet address on, an instance finds the instances on the person's other machines. Tailscale lists the machines of the network. Those of the same login that are connected and carry no tag are asked at `https://<machine>.<tailnet>.ts.net/_/health`, each at once and for at most three seconds. A machine whose answer begins with `voss` has an instance. An instance at another port than 443, or with the tailnet address off, is not found. `voss list` prints each found instance after its own links, and the settings of Home show them. Each is a link to the tailnet address of that instance. Nothing is kept: every list and every opening of the settings asks again.

## Release status

A release pairs a platform-specific `voss-<os>-<arch>` binary with `checksums.txt`. The binary includes the HUD, SDK, Home and bundled skills. The installer stages the runtime and matching skills, activates them and checks the supervised process against its health response. Failed activation restores the prior installation.

Settings reads the local version independently of the network. A host request checks GitHub for a newer stable release with the matching binary and checksums. A failed request leaves availability unknown. Checking performs no installation.

The managed runtime lives under `runtime/`. Removing the service, launcher, runtime and managed skill links preserves personal applications, project registrations, persistent grants, pins, preferences and local data. The older session installation has an independent lifecycle.
