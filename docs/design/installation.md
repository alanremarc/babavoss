[Baba Voss](../DESIGN.md) / Current player

# Personal installation

One desktop account owns the running Voss instance, its registry and personal data. The installed launcher selects that instance independently of the caller's working directory. Running a checkout directly selects the [monorepo profile](monorepo.md).

| Platform | Personal data directory | Supervisor at login |
| --- | --- | --- |
| Linux | `$XDG_DATA_HOME/voss` or `~/.local/share/voss` | systemd user service |
| macOS | `~/Library/Application Support/Voss` | LaunchAgent in the graphical session |

The desktop supervisor manages Voss itself. The proposed [tool process supervision](execution.md#process-lifetime) is a separate facility.

## Registry

The instance discovers personal applications under `skills/<package>/babas/<name>/`. Links in `projects/<scope>` identify registered directories. Each contributes packages under `skills/`, `.agents/skills/` and `examples/`. Each also contributes [local babas](monorepo.md#composition) from `.local/babas/` in the registered root. The URL uses the registration name. A missing directory leaves its links unresolved.

Registration names contain lowercase ASCII letters and digits separated by single hyphens. The names `personal`, `project` and `settings` are reserved. Registration never overwrites an existing name. Home can add a folder with no babas. Adding a project updates the running registry while preserving existing document handles.

Git is optional. For a registered Git root, Home lists the current branch or detached revision and available linked worktrees. A worktree key identifies the checkout independently of branch changes. Code comes from the registered installation. Only checkout-aware operations resolve their inputs against a linked tree.

## Local address

A browser opens Voss at `http://voss.localhost:7788`, or without a port where that is 80. The name keeps Voss apart from what runs at `127.0.0.1`: a cookie belongs to a host name and not to a port, so a program there never receives the one of Voss.

Voss listens on loopback alone, at the same port of `127.0.0.1` and `[::1]`, because a browser can choose either for the name. Without IPv6 on the machine it keeps to `127.0.0.1`. When another program holds the port at one of the two, Voss does not start and says which.

| Request | Answer |
| --- | --- |
| At `voss.localhost` and the port of Voss | Voss, after [access](#browser-access) |
| `GET /` without a query at `127.0.0.1` | A static page with status 200 that leads to the address above at once, and has a link to it. It runs no script. |
| `GET` or `HEAD` of another page at `127.0.0.1`, as in an older link | A redirect to the same path and query at the address above |
| `GET /_/health` at `127.0.0.1` | The health response, for the installer and other local checks |
| `GET /_/api/apps` at `127.0.0.1` | Always 401 |
| Anything else at `127.0.0.1` | Refused |

Nothing at `127.0.0.1` gives access or accepts a cookie, grant or token. Both ways to the new address have a fixed target that is never taken from the request, and remove the cookie that an earlier version left there. The statuses of `/` and `/_/api/apps` are those that the installer of 0.99.0 checks, so it can update to a later version.

Previews and the media of other programs stay at `127.0.0.1`. The name `voss.localhost` is reserved for Voss at every port, and so is the name of the HTTPS address. Voss leaves both out of the `origins` of a package.

The name protects against a server that a baba shows, and not against every program of the machine:

| Limit | Why |
| --- | --- |
| A program at another port gets the cookie when the browser opens `voss.localhost` at that port. | Cookies ignore ports. Voss never leads there, but a typed address or a link can. |
| A program that takes the port while Voss is stopped is taken for Voss, and gets the cookie. | Nothing in plain HTTP proves who answers. |

[HTTPS](#optional-local-https) helps with the second limit alone, and only at its own address: a program without the key of its certificate cannot answer there. It does not protect the cookie of the HTTP address. Its own cookie is Secure, but Chrome sends that one over plain HTTP too when the name ends in `.localhost`, so the first limit holds for both. Code that runs as the person can read the data directory in any case.

## Browser access

Opening a URL can display the access page. A deliberate request creates one pending comparison number for up to a minute. The native desktop dialog and page show the same six digits. The number correlates the request. The desktop supplies the decision.

| Decision | Browser state | Host state |
| --- | --- | --- |
| Allow once | Session cookie shared by tabs | In-memory grant until lock or host restart |
| Always allow | Persistent cookie for up to a year | Stored digest and expiry |
| Denial, cancellation, timeout or dialog failure | No new cookie | No new grant |

A successful request issues an HttpOnly, SameSite Strict cookie. A local recovery token can also establish temporary access. Each grant counts at the exact origin where it was given: scheme, name and port. Grants from `http://127.0.0.1` are ignored, so a browser asks once more at the new address. Lock revokes the presenting grant, expires its cookie and signals tabs on that origin. Other profiles retain their own grants. The browser grant leaves resource permissions and notebook encryption unchanged.

A Strict cookie is missing from the first request after a link on another site, so a browser that was let in can arrive at the access page. `HEAD /_/access` with `X-Voss: 1` tells that page where it stands: 204 for a browser with a grant at this origin and 401 for any other. It asks nobody, grants nothing and says nothing else. Without the header the answer is 403.

## Optional local HTTPS

An optional second listener serves the same instance, normally at `https://voss.localhost:8443`, beside the [local address](#local-address). It binds to IPv4 loopback. Port 443 permits a portless URL. A local TCP forwarder can carry the encrypted stream to the unprivileged port in `https/listen-port`.

The private `https/` directory contains `address`, `cert.pem` and `key.pem`. Voss checks the requested name, validity and key pair. Certificate trust is external to Voss. A failed HTTPS startup leaves the HTTP endpoint available. The launcher, `voss origin` and `voss list` prefer a valid configured HTTPS address.

Each origin checks its own host and origin headers and has separate grants, cookies and asset handles. HTTPS cookies are Secure and host-only. Changing origin requires separate browser authorization. Both endpoints share the desktop's pending request slot. Relative pins resolve against the active origin.

## Other devices

One instance serves every device of its person. With the tailnet address on, Voss is also reachable at `https://<machine>.<tailnet>.ts.net`, on the machine it runs on too, so one link opens the same view everywhere. The `tailnet` file in the data directory turns it on and holds its port. `voss origin` and `voss list` then prefer this address. The local addresses keep working as before.

```text
Browser ────────────┐
                    ├─ https, tailnet only ─→ tailscaled ─ loopback ─→ Voss ─→ HUD, babas, tools
voss --at <machine> ┘                         names the caller          └────→ a preview on 127.0.0.1:<port>
```

| Question | Contract |
| --- | --- |
| Who gets in? | Tailscale names the login behind each request, and replaces a name that the request brought itself. The login that owns the machine is admitted, with everything a local browser may do. Any other login, and a tagged machine, is refused. |
| Who can name a login? | Tailscale, and whatever else runs as root on the machine. Tailscale reaches Voss at a loopback port, which every program there can see. Before Voss reads a connection there, it asks Linux which account holds the other end. Only root, the account that Tailscale runs under, is heard. Every other connection is closed, those to previews too. |
| What about this machine itself? | Tailscale counts a request that this machine sends to its own tailnet address as one of its owner, whichever local account sent it. Voss admits it like one of any other device. |
| Where can it be on? | On Linux, with Tailscale running as root. Elsewhere Voss cannot tell who connects, so it keeps the address closed and says so. A command line on any system can use `voss --at`. |
| What does it replace? | The desktop dialog, the comparison number, the cookie and Lock. A device leaves by being removed from the tailnet. |
| What can a device do? | Open every page in a browser, and run every tool of the command line. |
| Who can reach it? | Devices of the tailnet. Nothing is published to the internet. The name of the machine appears in the public log of its certificate. |
| How long does it last? | Voss holds each address open with a foreground `tailscale serve`, a program of its own that leaves no configuration behind when it ends. Voss ends it when it stops in order, and opens it again after Tailscale was away. When Voss is killed or crashes, Linux ends it, however Voss was started. |

A tool answers with the loopback address of a preview, whoever asks. For a device, Voss replaces it in the answer when it is the start of a text and the package may show that address through `origins`. The replacement has the same port at the tailnet address. Voss passes its requests on to the preview, which sees its own loopback host and origin. Pictures, sounds, videos, pages and web sockets take the same way.

Voss answers 403 for a preview when `Sec-Fetch-Site` names another site, unless the request is a GET that opens the preview as a page of its own. It does the same when that header is missing or says `same-site` and the request carries an `Origin` other than this machine over HTTPS. Requests without an `Origin` pass in both cases, so a program gets in, and so does a picture or a frame on another machine that the browser counts as the same site. A link can open a preview from anywhere, with whatever a GET does there.

A command line reaches the instance of another machine with `voss --at <machine>`. The machine is named as Tailscale names it, with a port when the tailnet address has one. The device sends the words of the command. The instance runs them as its own command line does, and returns what that prints or how it failed. It takes the commands of tools and their help. The commands that manage an instance, such as `list` and `tailnet`, stay on its own machine. A device therefore needs the program and Tailscale, and no instance of its own. Help, [consequences](tools.md#consequences), scope and the recorded invocation are those of the instance that ran the command. Its history names the caller a device.

Only a program sends commands. A request that a page made is refused, so no site that the person visits can start one. A loopback address in the answer to a command stays as the tool gave it.

With the tailnet address on, an instance finds the instances on the person's other machines. Tailscale lists the machines of the network. Those of the same login that are connected and carry no tag are asked at `https://<machine>.<tailnet>.ts.net/_/health`, each at once and for at most three seconds. A machine whose answer begins with `voss` has an instance. An instance at another port than 443, or with the tailnet address off, is not found. `voss list` prints each found instance after its own links, and the settings of Home show them. Each is a link to the tailnet address of that instance. Nothing is kept: every list and every opening of the settings asks again.

## Release status

A release pairs a platform-specific `voss-<os>-<arch>` binary with `checksums.txt`. The binary includes the HUD, SDK, Home and bundled skills. The installer stages the runtime and matching skills, activates them and checks the supervised process against its health response. Failed activation restores the prior installation.

Settings reads the local version independently of the network. A host request checks GitHub for a newer stable release with the matching binary and checksums. A failed request leaves availability unknown. Checking performs no installation.

The managed runtime lives under `runtime/`. Removing the service, launcher, runtime and managed skill links preserves personal applications, project registrations, persistent grants, pins, preferences and local data. The older session installation has an independent lifecycle.
