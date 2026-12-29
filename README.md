<div align="center">

<img src="docs/brand/banner.png" width="100%" alt="Inkflow — think with a pen" />

**A local-first, hand-drawn whiteboard that runs on your own machine.**

Sketch ideas, plan with your team and share a live link. Your drawings stay on your device.

<a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/LICENSE-MIT-bc5509?style=for-the-badge&labelColor=1a1a1a" /></a>
<a href="https://github.com/Akashdeep-Patra/inkflow/issues"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-WELCOME-bc5509?style=for-the-badge&labelColor=1a1a1a" /></a>

</div>

<img src="docs/screenshots/editor.png" alt="The Inkflow editor: a hand-drawn rectangle, arrow and decision diamond on a white canvas" width="100%" />

## Install

### Homebrew

```sh
brew tap Akashdeep-Patra/inkflow
brew install inkflow
inkflow
```

Open **http://127.0.0.1:47821**. One binary ships the web app, the local server and the MCP endpoint. You need no Bun or Node install.

### From source

You need [Bun](https://bun.sh) and Node 20.19 or newer.

```sh
git clone https://github.com/Akashdeep-Patra/inkflow.git
cd inkflow
bun install
bun run dev
```

Open the URL that Vite prints. For the local server, build the web app and run it from source, or compile a standalone binary:

```sh
bun run build
bun run start

# Or compile one binary for this machine:
bun run build:binary
./dist/bin/inkflow-$(uname -s | tr '[:upper:]' '[:lower:]')-$(uname -m)
```

## Run in the background

`inkflow` starts the local server. If a daemon is already running, `inkflow` wakes it instead.

`inkflow --daemon` starts a supervisor that stays alive:

- The server child serves the app on `127.0.0.1:47821`.
- After 5 minutes with no requests, the server child stops to free memory.
- The daemon stays alive. The next request gets a short "Starting Inkflow…" page and the server starts again.
- If the server child crashes, the daemon restarts it after 5 seconds.

Install it as a login service:

```sh
bun run install:daemon
```

The installer also adds a marked block to the system hosts file for the Inkflow
local domains (`inkflow.com`, `inkflow.app`, `inflow.com`, `inflow.app`, plus
`www.` and `app.` names). It asks for admin rights when needed: a system prompt
on macOS, `sudo` on Linux, and a Windows admin prompt on Windows. Pass
`--no-hosts` to skip this, or `--domains <list>` to choose the domains.

On macOS it installs a launchd plist, on Linux a systemd user unit, and on
Windows a startup entry plus a background script.

Useful flags: `--port <port>`, `--host <host>`, `--idle <ms>`, `--daemon`, `--uninstall`, `--version`.

### Uninstall

Remove the login service, local routing entries and runtime state:

```sh
bun run uninstall
# or, with the installed binary:
inkflow --uninstall
```

The uninstall stops the daemon, removes the launchd, systemd or Windows service
file, and removes Inkflow-marked entries from `/etc/hosts` and `/etc/resolver`.
It also removes `~/.inkflow/daemon.json`, `instance.json`, `known_hosts` and the
daemon logs. Browser scenes stay in your browser. Remove the binary with your
package manager (`brew uninstall inkflow`), or delete it by hand.

### Local Inkflow domains

The optional domain gateway serves the same app on `inkflow.com`,
`inkflow.app`, `inflow.com`, `inflow.app`, and their subdomains when DNS points
them to loopback:

```sh
inkflow --domain-port 80
```

Set `--domains` or `INKFLOW_DOMAINS` to change the list. Port 80 needs admin
rights. Add TLS with `--domain-cert` and `--domain-key`. The installer adds the
hosts entries for you; `bun run uninstall` removes them. See
[Local domains](docs/local-domains.md) for HTTPS and limits.

## Share over a tunnel

There is no hosted Inkflow web app. When you start a live session, Inkflow
starts a tunnel that serves the app from your machine and builds guest links
from that tunnel URL. The `auto` provider tries `cloudflared`, then
`localhost.run` over OpenSSH, then a direct LAN URL when the server listens on
the network. No provider needs an account or credentials:

```sh
inkflow                         # auto tunnel on the first share
inkflow --tunnel-provider localhostrun
inkflow --tunnel-provider direct --host 0.0.0.0   # LAN IP URL, same network
```

See [Sharing over a tunnel](docs/sharing-tunnel.md) for the provider
comparison, MCP tools, limits, security rules, and automatic stop behavior.
The tunnel stops by itself when no host browser tab is actively sharing.

`/health` and `/mcp` need the bearer token. The server writes it to `~/.inkflow/instance.json`, together with the port and PID. Set `INKFLOW_TOKEN` to choose your own token.

## MCP

The local server exposes an MCP endpoint at `/mcp`. Tools act on the real app
through a loopback WebSocket bridge, so open Inkflow in a browser tab before
you call a tool. The tool set covers workspace and scenes, collections, shape
library, comments, settings, backup and restore, editor elements and actions,
exports, presentations, view controls, and live sessions.

See [Full-coverage MCP](docs/mcp-full-coverage.md) for the design, command list,
limits, and tests.

## Features

**Canvas** — rectangles, diamonds, ellipses, lines, arrows, freehand, text and frames. Hand-drawn strokes with hachure fills. Move, resize, rotate, lock, duplicate and group. Snap, zoom, minimap, zen mode and dark theme.

**Live sessions** — start from **Share**, pick view-only or can-edit, and send the tunneled link. Your machine serves the app and the session; guests draw with you over a direct WebRTC link. Close your lid or lose Wi-Fi and the room waits for you until the time limit.

<img src="docs/screenshots/live-session.png" alt="The Share dialog during a live session" width="100%" />

**Exports** — PNG, JPEG, WebP, SVG, editable `.excalidraw` JSON and PDF slides from frames.

**Workspace** — dashboard with live thumbnails, search, favorites, collections, starter shape library and one-click ZIP backup and restore.

<img src="docs/screenshots/dashboard.png" alt="The Inkflow dashboard with two scenes" width="100%" />

## Docs

- [Architecture](docs/architecture.md) — processes, binary, daemon and MCP
- [Sharing over a tunnel](docs/sharing-tunnel.md) — guest links from your machine
- [Local domains](docs/local-domains.md) — branded local domains and gateway
- [Full-coverage MCP](docs/mcp-full-coverage.md) — browser bridge, tools and tests
- [Live collaboration](docs/collab-lld.md) — live-session design
- [Editor actions](docs/editor-actions.md) — command palette and shortcuts
- [Backup and restore](docs/backup.md) — ZIP layout and checksums

## Good to know

- **No account.** Scenes live in your browser's IndexedDB. There is no database and no tracking.
- **Local by default.** The server binds to `127.0.0.1`. Nothing leaves your machine unless you start a live session.
- **Open source.** MIT license.

## Known limits

- A guest can take over the host seat after the host is away for 10 seconds. There is no way to hand the seat over on purpose while the host is here.
- One host writer per session. A second host tab is refused.
- A relay fallback runs when a direct connection fails. No TURN server is set up.
- The host seat is kept per tab. Closing the tab or quitting the browser loses it.
- No account sync between devices yet. Use backup and restore to move scenes.

## Contributing

Got an idea or found a bug? Open an [issue](https://github.com/Akashdeep-Patra/inkflow/issues) or a pull request.

1. Fork the repo and make a branch.
2. Run `bun run typecheck`, `bun run test` and `bun run build` before you open a pull request.
3. Keep the theme tokens and existing UI primitives. Do not add a new color outside `src/client/styles/globals.css`.
4. Write short sentences in code comments and commit messages. Explain why, not what.

## License

[MIT](LICENSE) © 2026 Akashdeep Patra. The Inkflow name and logo belong to the project.
