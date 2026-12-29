# Sharing over a tunnel

Inkflow has no hosted web app. When you share a scene, your machine is the
server. Inkflow starts a tunnel to the local server and gives each guest a link
that points to that tunnel. The guest loads the app, joins the live session, and
receives scene updates through the tunnel. Nothing is copied to a hosted
Inkflow service.

## How a share works

1. The host clicks **Start live session** (or calls the MCP tool
   `start_live_session`).
2. `POST /api/sessions` starts the share tunnel if needed. The response includes
   `shareBaseUrl` and `tunnel`.
3. The host browser stores that base URL for the session token. The shared scene
   link is `<shareBaseUrl>/s/<token>` and each named invite is
   `<shareBaseUrl>/l/<token>?k=<seat>`.
4. The guest opens the exact URL. The tunnel forwards HTTP and WebSocket traffic
   to the host's Inkflow server on `127.0.0.1` (or the configured host).
5. The live session, WebRTC signalling, relay fallback, and snapshots stay on the
   host machine.

While the tunnel is running, the HTTP Host check allows the tunnel hostname.
Loopback and configured local domains still work. Tunnel hostnames are dropped
when the tunnel stops.

Only the guest app and live-session routes are open on the tunnel hostname.
Inkflow refuses these requests from the tunnel host:

- Tunnel control routes (`/api/tunnel`).
- New live session creation (`POST /api/sessions`).
- The MCP endpoint (`/mcp`).
- The local MCP browser bridge (`/api/agent`).

Guest link pages also do not connect to the MCP browser bridge. Tunnel control,
MCP, and starting a session stay on this machine.

## Automatic stop

Inkflow stops the tunnel when no host browser tab is sharing anymore. The
tunnel stays open only while a live session exists and the host tab is
connected. If the host tab closes, the session ends, or no session exists, the
tunnel stops after the idle grace period.

The grace period defaults to 30 seconds. Change it with `INKFLOW_TUNNEL_IDLE_MS`
(milliseconds). A manual `start_share_tunnel` call also stops after this period
when no live session is active. The server child can idle out after the tunnel
stops.

## Provider comparison

| Option | Account | Install on macOS | WebSocket | URL | Main limits |
| --- | --- | --- | --- | --- | --- |
| **Cloudflare Quick Tunnel** (`cloudflared`) | None | `brew install cloudflared`, or download the binary | Yes (HTTPS/WSS) | Random `https://*.trycloudflare.com` | URL changes each start; best-effort only; some networks fail to resolve new quick-tunnel hostnames |
| **localhost.run over OpenSSH** | None | Built-in `ssh` | Yes (SSH forwards raw TCP; HTTPS/WSS at the edge) | Random `https://*.app.lhr.life` | Free tier is slowed when busy and the domain can rotate; third-party relay |
| **localtunnel** | None | `npm i -g localtunnel` or `npx` | Partial; long-lived sockets can drop | Random `https://*.loca.lt` | Browser interstitial asks for the tunnel password; best-effort volunteer host |
| **Direct LAN URL** (`direct`) | None | None | Yes (same server) | `http://<lan-ip>:<port>` | Same LAN only; needs `--host 0.0.0.0`; no HTTPS; IP can change with DHCP |
Inkflow implements `cloudflared`, `localhostrun`, `localtunnel`, `direct`
(LAN IP), and `local` (loopback, for tests or same-machine use). It does not
bundle any tunnel binary. No built-in provider needs an account or credentials.
The `auto` provider tries installed providers in this order: `cloudflared`,
`localhostrun`, then `direct` when the server listens on a non-loopback address.

### Stable URLs and traffic visibility

The built-in command providers give a random URL on each start and need no
account. For a stable address, you need an account or your own server: Cloudflare
named tunnels (Cloudflare account and domain), Tailscale Funnel (Tailscale
account), or a self-hosted open-source tunnel such as frp or bore on a server you
control. These are not built into Inkflow yet. Use `direct` on a trusted LAN, or
point your own reverse proxy at the local Inkflow port. The local server still
enforces its Host checks, so add the proxy hostname with `--domains` and keep the
proxy private to your guests.

After a command provider prints its URL, Inkflow probes the public URL from the
host machine. If the URL is not reachable, that provider is stopped and the
next `auto` candidate is tried. This is why a broken quick-tunnel DNS name falls
back to localhost.run instead of giving guests a dead link.

## Commands, env, and MCP

```sh
# Default: try providers in order, then fall back
inkflow

# Choose a provider
inkflow --tunnel-provider cloudflared
inkflow --tunnel-provider localhostrun
inkflow --tunnel-provider localtunnel
inkflow --tunnel-provider direct --host 0.0.0.0

# LAN URL without a public tunnel
INKFLOW_TUNNEL_PROVIDER=direct inkflow --host 0.0.0.0
```

| Variable | Effect |
| --- | --- |
| `INKFLOW_TUNNEL_PROVIDER` | `auto`, `cloudflared`, `localhostrun`, `localtunnel`, `direct`, `local` |
| `INKFLOW_CLOUDFLARED` | Path to a `cloudflared` binary |
| `INKFLOW_SSH` | Path to `ssh` for the localhost.run provider |
| `INKFLOW_LOCALTUNNEL` | Path to a `localtunnel` command |
| `INKFLOW_TUNNEL_TIMEOUT_MS` | Time to wait for a provider to print its URL (default 45 s) |
| `INKFLOW_TUNNEL_VERIFY_MS` | Time to probe a command tunnel URL (default 8 s; `0` skips the probe) |
| `INKFLOW_TUNNEL_IDLE_MS` | Stop after this time with no sharing host tab (default 30 s) |

HTTP API (same-origin):

- `GET /api/tunnel` — current status, provider, public URL, local URL, available providers.
- `POST /api/tunnel` — start the tunnel; body `{ "provider": "auto" }` is optional.
- `DELETE /api/tunnel` or `POST /api/tunnel/stop` — stop the tunnel.

MCP tools:

- `get_share_tunnel` — read tunnel status and available providers.
- `start_share_tunnel` — start a tunnel, with an optional `provider`.
- `stop_share_tunnel` — stop the tunnel.
- `start_live_session`, `create_live_invite`, `get_live_session`, and
  `list_live_invites` return links built from the tunnel base URL.

The `local` provider returns the request origin (`http://127.0.0.1:<port>` by
default). It exists for automatic tests and same-machine links. Use
`localhostrun`/`cloudflared`/`localtunnel` for guests on another network, or `direct`
with `--host 0.0.0.0` for guests on the same LAN.

## Limits and safety

- A public tunnel exposes the guest app and live-session routes while it runs.
  Session tokens and single-browser invites gate live sessions. Stop the tunnel
  with `stop_share_tunnel` or `DELETE /api/tunnel` when sharing is over.
- Tunnel control, new session creation, `/mcp`, and the `/api/agent` bridge are
  blocked on the tunnel hostname. They work only from this machine.
- The server child does not idle out while a tunnel is running. The tunnel
  stops when no sharing host tab is connected, when the server stops, when the
  tunnel is stopped, or when the provider process exits.
- HTTP responses set `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  no-referrer`, and `X-Frame-Options: DENY` so link tokens do not leak in
  referrers and the app cannot be framed.
- Tunnel providers can see traffic that passes through them. Do not share
  sensitive scenes over a provider you do not trust. Use a self-hosted tunnel
  or `direct` when traffic must stay private.
- A tunnel URL changes when the tunnel restarts. Existing guest links stop
  working. Start a new session to issue new links.
- `localtunnel` is an optional adapter and is not exercised by the automatic
  tests; `cloudflared` and `localhostrun` were tested on macOS against a local
  server, including HTTP, WebSocket, live-session join, and guest WebSocket
  welcome.

## Verification

- Unit tests: `tests/server/tunnel.test.ts` covers URL parsing for the command
  providers, `local` and `direct` providers, missing-provider errors, and the
  MCP tunnel tools.
- E2E: `e2e/mcp.spec.ts` starts a live session with the `local` provider, checks
  that `shareBaseUrl` and `tunnel` match, joins a guest, and exercises
  `get_share_tunnel`, `stop_share_tunnel`, and `start_share_tunnel`.
- Real tunnel check: a local server with `auto` fell back from `cloudflared`
  (quick-tunnel DNS did not resolve on the test network) to `localhostrun`.
  Through the public `*.lhr.life` URL, `/` returned 200, `/health` returned the
  server version, `/s/<token>` and `/api/sessions/<token>` returned 200, and a
  guest join over the tunnel returned a ticket and a live-session WebSocket
  `welcome` frame.
- Security tests: `tests/server/tunnelSecurity.test.ts` checks that tunnel
  control, new session creation, `/mcp`, and `/api/agent` are refused on the
  tunnel host and still work on the local host.
