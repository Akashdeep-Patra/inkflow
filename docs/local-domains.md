# Local Inkflow domains

Inkflow can serve the same local app and workspace on branded local domains.
Open `inkflow.com`, `inkflow.app`, `inflow.com`, `inflow.app`, or any subdomain
such as `app.inkflow.com`, and the browser reaches the local server.

This is opt-in. The default address stays `http://127.0.0.1:47821`.

## Domain list

The built-in list is:

- `inkflow.com`
- `inkflow.app`
- `inflow.com`
- `inflow.app`

Every subdomain of a listed domain is allowed too. Loopback names
(`localhost`, `*.localhost`, `127.0.0.1`, `::1`) are always allowed.

Change the list with `--domains` or `INKFLOW_DOMAINS`:

```sh
inkflow --domains inkflow.com,inkflow.app
INKFLOW_DOMAINS="inkflow.com, inkflow.app" inkflow
```

Entries may be domains, wildcard prefixes (`*.inkflow.com`), or full URLs.
Invalid entries are dropped. An empty list falls back to the defaults.

## How it fits together

1. **DNS** points the domain to loopback (`127.0.0.1`).
2. **Domain gateway** listens on a standard web port and forwards to the local
   Inkflow port. It allows only loopback and configured domains.
3. **Local server** accepts those domains in `Host` and `Origin` checks for the
   app, `/api` live sessions, and the `/api/agent` MCP browser bridge.

```
browser -> http://app.inkflow.com -> domain gateway :80 -> Inkflow :47821
```

`src/server/domains.ts` holds the domain list parser and matching rules.
`src/server/domainGateway.ts` is the reverse proxy. It preserves the original
`Host` header and proxies HTTP requests and WebSocket upgrades. Unknown
domains get HTTP 404 and disallowed origins get HTTP 403.

## Run the gateway

Start the server with a domain port. Port 80 needs admin rights on macOS and
Linux. Run the gateway with the needed privileges, or use a port above 1024
and put your own reverse proxy in front of it.

```sh
inkflow --domain-port 80
```

Other flags and environment variables:

| Flag | Environment | Default | Purpose |
| --- | --- | --- | --- |
| `--domains <list>` | `INKFLOW_DOMAINS` | `inkflow.com,inkflow.app,inflow.com,inflow.app` | Allowed domains and subdomains |
| `--domain-port <port>` | `INKFLOW_DOMAIN_PORT` | off | HTTP gateway port |
| `--domain-host <host>` | `INKFLOW_DOMAIN_HOST` | `127.0.0.1` | Gateway bind address |
| `--domain-cert <path>` | `INKFLOW_DOMAIN_CERT` | off | TLS certificate (enables HTTPS gateway) |
| `--domain-key <path>` | `INKFLOW_DOMAIN_KEY` | off | TLS private key (enables HTTPS gateway) |

In daemon mode the supervisor owns the gateway and keeps it open while the
server child idles down. The first request wakes the app as usual.

## Point DNS to loopback

### Hosts file

`bun run install:daemon` adds the domains to the system hosts file for you:
`/etc/hosts` on macOS and Linux, and
`%SystemRoot%\System32\drivers\etc\hosts` on Windows. Use `--no-hosts` to skip
this step or `--domains` to pick other domains. `bun run uninstall` removes the
same marked block on all three systems.

The block looks like this:

```
# inkflow-routing-start
127.0.0.1 inkflow.com www.inkflow.com app.inkflow.com # inkflow
127.0.0.1 inkflow.app www.inkflow.app app.inkflow.app # inkflow
127.0.0.1 inflow.com www.inflow.com app.inflow.com # inkflow
127.0.0.1 inflow.app www.inflow.app app.inflow.app # inkflow
# inkflow-routing-end
```

You can also add lines by hand. A hosts file does not support wildcards. For
every subdomain, use a local DNS resolver or add each name.

### Wildcard subdomains

A hosts file cannot route every subdomain. On macOS you can send a whole domain
to a local DNS server with a file in `/etc/resolver`. Point your resolver at a
small DNS responder that answers `127.0.0.1` for the configured domain. On
Windows you can use the router or a local DNS server for the network. On any
system you can use a public wildcard DNS name that already answers loopback.
Do not ship a private key for a public domain.

## HTTPS

Browsers may try HTTPS first. The gateway supports TLS when you pass a
certificate and key:

```sh
inkflow --domain-port 443 --domain-cert ~/.inkflow/local-cert.pem --domain-key ~/.inkflow/local-key.pem
```

Use a local certificate authority that the browser and system trust (for
example a CA you create and add to the system keychain). The app never ships a
private key for a public domain.

## Limits and security

- The branded address is a view of the same local instance and workspace, not
  a second server. Scenes stay in the browser's IndexedDB for that origin.
- A different origin has its own browser storage. Scenes created on
  `http://127.0.0.1:47821` are not visible on `http://inkflow.com` unless you
  use backup and restore.
- Only configured domains and loopback are served. Other domains get 404.
- The gateway forwards `/health` and `/mcp` under the same bearer-token rule
  as the main port.
- Ports below 1024 need elevated rights and can conflict with other web
  servers.
- The `.app` top-level domain is on the browser HSTS preload list, so browsers
  always use HTTPS for `inkflow.app` and `inflow.app`. Run the gateway with
  `--domain-cert` and `--domain-key` for those domains.
- Plain HTTP domains are not secure browser contexts. Inkflow falls back for
  element IDs, but WebCrypto features such as live sessions need HTTPS.
