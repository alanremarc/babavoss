# Other devices

Voss can open on the person's other computers and phones through their Tailscale network. The machine that runs Voss has to be Linux, with Tailscale running as root, as its packages set it up. On a Mac, `voss tailnet on` refuses, while `voss --at` works. Each device needs Tailscale, signed in to the login that owns this machine. MagicDNS and HTTPS certificates have to be on for the tailnet, under DNS in the Tailscale admin console.

1. Tell the person what it means: every device of that login gets everything a browser or a command line on this machine may do, with no prompt. Other people in the tailnet stay out. Every local account of such a device counts as the person, on this machine too. The name of the machine appears in a public log of certificates.
2. After a yes, run `~/.local/bin/voss tailnet on`. It prints the address, or says what Tailscale lacks. If another service already has port 443 of the tailnet, add a port, as in `voss tailnet on 8443`.
3. Run `bash scripts/manage.sh restart`, then open the printed address. The first opening can take half a minute, while Tailscale gets the certificate.
4. From now on `voss list` prints links that open on every device, this one included. The earlier addresses keep working here.
5. A command line on another device runs its commands here with `voss --at <machine>`, as in `voss --at desk tools`. That device needs the `voss` program and Tailscale, and no Voss of its own. With a port from step 2 the machine is `desk:8443`.

`~/.local/bin/voss tailnet off` and a restart end it. When the address does not open, the log of the service says why, for example that Tailscale is not connected. Voss tries again every few seconds. A single device loses access when the person removes it in Tailscale.

Never use `tailscale funnel` for Voss, because it publishes to the internet.
