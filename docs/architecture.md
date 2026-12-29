# Architecture

Inkflow is one local Bun process plus a browser app.

## Processes

| Part | Where | Job |
| --- | --- | --- |
| Browser app | `src/client/`, `src/routes/` | Editor and dashboard. Scenes live in IndexedDB. |
| Local server | `src/server/` | Serves the app, `/api` for live sessions and `/mcp` for agents. |
| CLI | `src/server/cli.ts` | Starts the server, or supervises it with `--daemon`. |
| Standalone binary | `scripts/build-binary.ts` | Embeds the client files and server bundle. No Bun install needed. |

## Server endpoints

| Path | Purpose |
| --- | --- |
| `/` | Built web app |
| `/health` | Version and status (bearer token required) |
| `/mcp` | MCP over Streamable HTTP (bearer token required) |
| `/api/agent` | WebSocket bridge from browser tabs for MCP tools |
| `/api/sessions` | Live-session routes and snapshot endpoint |
| `/api/sessions/:token/socket` | WebSocket signalling and relay |
| `/api/tunnel` | Start, read, and stop the local share tunnel |

The server binds to `127.0.0.1` by default. `INKFLOW_HOST` changes the host.

## Share tunnel

Inkflow has no hosted web app. A live session starts a local tunnel
(`src/server/tunnel.ts`) that serves the same local server through a public or
LAN URL. The tunnel manager supports `cloudflared`, `localhostrun` over
OpenSSH, `localtunnel`, `direct` LAN IP, and `local` for tests. `auto`
tries the available providers and probes the public URL before using it. The
HTTP server allows the active tunnel hostname in Host checks. Tunnel control,
new session creation, `/mcp`, and the `/api/agent` bridge are blocked on the
tunnel hostname. The tunnel stops on its own when no host browser tab is
sharing. `POST /api/sessions` starts the tunnel and returns `shareBaseUrl`; the
client uses that base for `/s/<token>` and `/l/<token>?k=<seat>` links. See
[sharing-tunnel.md](sharing-tunnel.md).

## Local domains

The server accepts loopback hosts and the configured domain list (default
`inkflow.com`, `inkflow.app`, `inflow.com`, `inflow.app` and their subdomains)
in Host and Origin checks for HTTP, live sessions, and the agent bridge.
`--domain-port` starts the reverse-proxy gateway for those domains. The daemon
supervisor owns the gateway in daemon mode. See [local-domains.md](local-domains.md).

## Instance files

| File | Content |
| --- | --- |
| `~/.inkflow/instance.json` | `{ port, token, pid, version }` written by the server |
| `~/.inkflow/daemon.json` | `{ pid, port }` written by the daemon supervisor |

`inkflow` reads `daemon.json`. If the daemon PID is alive, `inkflow` sends a wake request and exits instead of starting a second server.

## Daemon and idle stop

`inkflow --daemon` is a small supervisor. It starts the server as a child process and stays alive.

- Default idle timeout is 5 minutes. Change it with `--idle <ms>` or `INKFLOW_IDLE_TIMEOUT`.
- When the server child exits with code 0, the daemon listens on the same port. It answers requests with a 503 "Starting Inkflow…" page that retries after 2 seconds.
- The first request starts a new server child. The UI loads on the retry.
- When the server child exits with a non-zero code, the daemon restarts it after 5 seconds.
- `SIGINT` or `SIGTERM` stops the child and removes `daemon.json`.

`bun run install:daemon` installs the daemon as a launchd service on macOS and a systemd service on Linux. Both restart it on failure and at login.
The installer also adds an Inkflow-marked block to `/etc/hosts` for the local
domains. It asks for admin rights when needed. Use `--no-hosts` to skip this or
`--domains <list>` to pick the domains.

`bun run uninstall` (or `inkflow --uninstall`) stops the daemon, removes the
launchd, systemd or Windows service file, and removes Inkflow routing entries
from `/etc/hosts` and `/etc/resolver` when they have an `# inkflow` marker. On
macOS and Linux it asks for admin rights to update the hosts file. It
also removes `daemon.json`, `instance.json`, `known_hosts` and the daemon logs.
Other files in `~/.inkflow`, browser scenes and the installed binary stay. Use
your package manager to remove the binary.

## MCP and commands

- `src/server/commandRegistry.ts` holds the command layer exposed by MCP.
- `src/server/domains.ts` — allowed local domain list and Host/Origin matchers.
- `src/server/domainGateway.ts` — reverse proxy for local domains, including
  WebSocket upgrades.
- `src/server/tunnel.ts` and `src/server/tunnelRoutes.ts` — share tunnel
  providers, URL probe, lifecycle, and `/api/tunnel` routes.
- `src/server/mcpAdapter.ts` exposes it at `/mcp` with the MCP TypeScript SDK.
- `src/server/mcpStdio.ts` is a stdio bridge. It forwards JSON-RPC to `/mcp` using the port and token in `instance.json`.
- `src/server/agentBridge.ts` runs the `/api/agent` WebSocket bridge. It accepts
  same-origin or loopback browser tabs and routes tool requests to the active
  tab. Editor-only tools go to the open editor scene; workspace tools use the
  latest tab.
- `src/server/browserCommands.ts` defines the MCP tools backed by the browser:
  workspace/scenes, collections, library, comments, settings, backup/restore,
  editor elements/actions/exports, presentations, view controls, live
  sessions, and share tunnel controls.
- Browser tabs connect from `src/client/lib/agentBridge.ts` (mounted by
  `AgentHost` in the root route) and answer with the real IndexedDB API and
  live editor state. See [mcp-full-coverage.md](mcp-full-coverage.md).
- `FileSceneStore` and the `sceneCommands`/`extendedCommands` layers remain for
  legacy compatibility and their tests. The default server registry does not
  register them. Browser scenes stay in IndexedDB; no server scene copy is used.
- A browser tab must be open for browser-backed tools. If no tab or editor is
  open, the tool returns a clear error.

## Data and backups

- Browser scenes: IndexedDB.
- Backup ZIP layout and checksums: [backup.md](backup.md).
- Live sessions: in memory only. See [collab-lld.md](collab-lld.md).
