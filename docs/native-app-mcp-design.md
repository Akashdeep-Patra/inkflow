# Inkflow Native: System Design

Status: Implemented for scaffold, instance discovery, stdio bridge, and data-level command parity. Date: 2026-12-28. Owner: Akashdeep Patra.

## 1. Summary

Inkflow is today a local-first web app. It runs in a browser, stores scenes in
IndexedDB, and shares live sessions over WebRTC with a Cloudflare Worker.

This design turns Inkflow into an installable Node package. The app opens one fixed local URL on the user's
machine. The same app instance also exposes an MCP server. The MCP server talks
to that exact running instance. AI agents can then draw, edit, export, and
manage scenes through MCP. No cloud account is needed. No second process owns
data.

Core rule: one app instance owns all state. The UI and the MCP server are two
doors into the same command layer.

## 2. Problem and goals

### 2.1 Problem

- Browser-only apps lose the feel of a native app. There is no dock icon, no
  file association, no offline guarantee beyond the browser cache.
- Agents cannot reach a browser tab in a stable way. There is no local API or
  MCP endpoint tied to the user's own data.
- Existing local-first whiteboards split the story. Some store files but expose
  no MCP. Some expose MCP but only against a cloud workspace. Some need a
  separate server process.

### 2.2 Goals

1. Install once. Open like a normal app on macOS and Windows.
2. Always serve the editor at one stable local URL, for example
   `http://127.0.0.1:47821/`.
3. Expose an MCP server bound to that exact running instance.
4. Let MCP do every user-facing feature: draw, edit, select, style, group,
   export, import, search, manage collections, run presentation mode.
5. Keep data local-first. Scenes stay on the user's disk. No account needed.
6. Keep the hand-drawn Excalidraw-style look and the local-first promise.
7. Support live collaboration the same way the web app does.

### 2.3 Non-goals

- No hosted multi-tenant cloud. The cloud Worker can stay for optional sharing.
- No per-seat pricing for MCP. MCP is part of the app.
- No rewrite of the canvas engine. Reuse the React renderer.
- No new database server. Use local files and IndexedDB inside the app.

## 3. Competitor landscape

| Product | Local-first | MCP | Gap versus this design |
| --- | --- | --- | --- |
| tldraw office/offline | Yes, local files and self-hosted server | Agent skills, not clearly MCP to the local server | Server licence and network focus |
| Excalidraw / Excalidraw+ | Browser storage; Plus is cloud | Plus MCP is a cloud endpoint | No desktop app; MCP is not tied to a local instance |
| xcalidraw | Yes, desktop | Localhost MCP while app is open | Drawing manager, no documented local browser URL |
| Drawbox | Yes, desktop | stdio MCP with safe merges | Folder-as-database; no multi-user model |
| Penpot | Self-host possible | Local MCP plus plugin | Design tool, not hand-drawn sketching |
| AFFiNE | Local-first desktop | MCP against server workspace | MCP is server-side, not a local-only instance |
| Anytype | Local-first, encrypted | Local API plus MCP | No freehand whiteboard |
| Joplin | Local-first | Built-in MCP on localhost | Whiteboards are JSON Canvas cards |
| Miro / Figma | Cloud only | Cloud or desktop MCP with cloud account | Quotas and accounts |
| Obsidian Canvas | Local vault | Community plugin only | No first-party MCP |

Conclusion: the open space is a hand-drawn desktop whiteboard that serves its
own localhost URL and exposes MCP against that live local instance, with no
account and no quota.

## 4. Requirements

### 4.1 Functional

- FR1. Install on macOS and Windows from a single installer.
- FR2. Launch shows a window and serves the editor at one fixed local URL.
- FR3. Scenes save to a local folder chosen by the user.
- FR4. MCP tools cover 100 percent of editor actions.
- FR5. Agents can read document state, selection, and a screenshot.
- FR6. Agents can undo and redo through MCP.
- FR7. Live collaboration still works over WebRTC.
- FR8. Backup and restore still work.
- FR9. Export PNG, SVG, PDF, JSON, and `.inkflow` through MCP.
- FR10. One instance only. A second launch focuses the first window.

### 4.2 Non-functional

- NFR1. App cold start under 3 seconds on a mid-range laptop.
- NFR2. Idle memory under 200 MB.
- NFR3. Installer under 150 MB on Windows.
- NFR4. MCP round trip under 100 ms for a simple tool call.
- NFR5. No data leaves the machine unless the user starts a live session.
- NFR6. MCP endpoint reachable only from the local machine.
- NFR7. Auto-update without breaking local data.

## 5. Framework decision

### 5.1 Options

| Option | Size | Memory | Auto-update | Single instance | MCP fit | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Node package | about 50 MB | under 100 MB idle | npm start | Not built in | TypeScript SDK, current spec | Default |
| Tauri 2.x | 3 to 7 MB | 59 to 108 MB idle | Plugin, needs signature | Plugin | Rust SDK | Use if size is a hard limit |
| Wails v3 | about 10 MB | 143 to 194 MB idle | Built in | Built in | Go SDK | Use if backend stays Go |
| Raw webview | A few MB | Similar to system webview | None built in | None built in | SDK available | Not recommended |
| Native (SwiftUI/WinUI) | Varies | Lowest | Per platform | Per platform | SDK available | Too much platform code |

### 5.2 Decision

Default to a Node package. Reasons:

- The codebase is TypeScript and React. A Node package keeps that stack.
- Node gives a real HTTP server in the main process. MCP over Streamable HTTP
  is simple.
- Single instance and auto-update are built in on macOS and Windows.
- The MCP TypeScript SDK is Tier 1 and tracks the current spec.
- Memory is acceptable for a whiteboard app.

Keep Tauri as a documented fallback if installer size becomes a blocker. Do
not use Tauri 3 alpha. Do not use raw webview.

## 6. High-level architecture

```mermaid
flowchart LR
    U[User] --> W[Desktop window]
    W --> R[React editor]
    R --> C[Command layer]
    C --> S[Local store]
    S --> D[Scene files on disk]
    A[AI agent] -->|stdio| B[MCP bridge]
    B -->|authenticated loopback HTTP| M[MCP adapter]
    M --> C
    C --> R
    W --> L[Local HTTP server]
    L --> R
    L --> M
```

Rules:

- One process owns state. It is the Node server process.
- The renderer process draws the UI. It calls the main process through IPC.
- The local HTTP server runs in the main process.
- The MCP adapter runs in the main process and calls the same command layer.
- The MCP bridge is a small stdio process. It forwards JSON-RPC to the main
  process. It holds no state.

## 7. Component design

### 7.1 Main process

- Single instance lock via `app.requestSingleInstanceLock()`.
- Bind HTTP server to `127.0.0.1:PORT`.
- Serve the built web app from a local folder.
- Host the MCP endpoint at `/mcp`.
- Own the file system, IndexedDB shim, and auto-update.
- Hold the auth token in memory and in the OS secret store.

### 7.2 Browser

The web app runs in the user's browser. The Node server only serves the built files and the MCP endpoint. The browser talks to the command layer through the local HTTP API.

### 7.3 Command layer

- One registry of commands. Each command has a name, typed input, typed output,
  a handler, and metadata (read-only, destructive, idempotent).
- The UI invokes commands. MCP invokes the same commands.
- Commands emit events. The UI listens and re-renders.
- Every command is undoable where it makes sense.

### 7.4 Local HTTP server

Status: implemented in `src/server/httpServer.ts` with a `staticDir` option; `GET /` serves `index.html` and static files from that folder.

- Framework: Express or Fastify in Node.
- Routes:
  - `GET /` serves the editor.
  - `GET /health` returns version and status.
  - `POST /mcp` is the MCP Streamable HTTP endpoint.
  - `GET /assets/*` serves static files.
- Binds to `127.0.0.1` by default. Set `INKFLOW_HOST` to bind to a domain name that resolves to loopback.

### 7.5 MCP adapter

- Uses the MCP TypeScript SDK.
- Transports: Streamable HTTP as primary, stdio through the bridge.
- Exposes tools, resources, and a few prompts.
- All tools are thin adapters over the command layer.

### 7.6 MCP bridge

Status: implemented in `src/server/mcpStdio.ts` as a stdin/stdout relay. It reads JSON-RPC from stdin, writes one JSON message per line to stdout, forwards requests to the local HTTP MCP endpoint, and uses `~/.inkflow/instance.json` for port and token.

- A separate small executable or the main executable in `mcp` mode.
- Reads JSON-RPC from stdin, writes to stdout.
- Forwards to `http://127.0.0.1:PORT/mcp` with the bearer token.
- Logs only to stderr.
- If the main app is not running, starts it headless and waits, or returns a
  clear error. Never creates a second document.

## 8. Data flow

### 8.1 User draws a shape

```mermaid
sequenceDiagram
    participant U as User
    participant R as Renderer
    participant C as Command layer
    participant S as Local store
    U->>R: drag to draw rectangle
    R->>C: createShape(input)
    C->>S: write scene file
    C-->>R: event sceneChanged
    R->>R: re-render
```

### 8.2 Agent creates a shape through MCP

```mermaid
sequenceDiagram
    participant A as AI agent
    participant B as MCP bridge
    participant M as MCP adapter
    participant C as Command layer
    participant R as Renderer
    A->>B: tools/call create_shape
    B->>M: HTTP POST /mcp
    M->>C: createShape(input)
    C->>C: validate, apply, undo record
    C-->>M: result with ids and revision
    C-->>R: event sceneChanged
    M-->>B: tool result
    B-->>A: JSON-RPC response
```

### 8.3 Agent reads state and verifies

```mermaid
sequenceDiagram
    participant A as AI agent
    participant M as MCP adapter
    participant C as Command layer
    A->>M: tools/call get_scene_tree
    M->>C: getSceneTree()
    C-->>M: tree JSON
    M-->>A: structured content
    A->>M: tools/call get_viewport_screenshot
    M->>C: renderScreenshot()
    C-->>M: PNG bytes
    M-->>A: image content
```

## 9. Local-only URL and single instance

### 9.1 Port

- Default port: `47821`. Configurable in settings.
- Bind to `127.0.0.1` only.
- If the port is busy, fail closed with a clear error. Do not guess who holds
  it.
- Optionally write a discovery file with the actual port for the bridge.

### 9.2 Single instance

1. Acquire the single instance lock before binding the port.
2. On a second launch, focus the existing window and pass arguments to it.
3. The MCP bridge must not use the normal second-instance path. It needs a
   special proxy mode.

### 9.3 Discovery file

Path: `~/.inkflow/instance.json`. Content:

```json
{
  "port": 47821,
  "token": "random-per-install",
  "pid": 12345,
  "version": "1.0.0"
}
```

The bridge reads this file to find the running instance.

### 9.4 Branded local domain (optional)

Status: not implemented. The design keeps the fixed port as the default and leaves the branded domain opt-in.

The user asked if a normal address like `inflow.app` can open the local app.
This is possible, with limits.

Option A: public DNS A record to 127.0.0.1.

- You register a domain you own, for example `inflow.app`.
- You set its DNS A record to `127.0.0.1`.
- Every browser that resolves that name gets the user's own loopback address.
- No hosts file change is needed on each machine.
- This is how `localtest.me` and `localdev.me` work.

Limits of Option A:

- The port stays in the URL unless the app binds port 80 or 443.
- Binding port 80 or 443 needs admin rights and can clash with other apps.
- HTTPS needs a certificate the browser trusts. A public CA can issue one for a
  real domain, but shipping the private key in the app is unsafe. The safer path
  is a local CA created by the installer and added to the system trust store.
- A plain HTTP page on a public domain is not a secure context. Some browser
  features then behave like a normal website, not like localhost.

Option B: hosts file entry on each machine.

- The installer adds `127.0.0.1 inflow.app` to the hosts file.
- This needs admin rights during install.
- It works offline and does not depend on public DNS.
- It has the same port and certificate limits as Option A.

Option C: use the reserved `.localhost` name.

- Names like `inflow.localhost` resolve to loopback in modern browsers without
  DNS or hosts file changes.
- Command-line tools and some OS resolvers may still need a hosts entry.
- The port still stays in the URL.

Recommendation:

- Keep the fixed port as the reliable default: `http://127.0.0.1:47821/`.
- Offer an optional branded address as a convenience, not as the only path.
- If the branded address is enabled, run a small privileged helper or reverse
  proxy on port 80 or 443 that forwards to the app port.
- Use a local CA installed by the installer for HTTPS on the branded address.
- Never ship a private key for a public domain in the app.
- Document that the branded address is a view of the same instance, not a
  second server.

## 10. MCP server design

### 10.1 Transport

- Primary: Streamable HTTP at `http://127.0.0.1:PORT/mcp`.
- Compatibility: stdio through the bridge for clients that need it.
- Do not build new code on HTTP+SSE. It is deprecated.

### 10.2 Server instructions

Sent to the client at connection time. Content:

- Coordinate system and units.
- How to discover scenes and nodes.
- Undo and revision behavior.
- Safe editing order.
- Screenshot workflow for verification.
- Rule: always read before writing.

### 10.3 Tool naming

- Names use ASCII letters, digits, underscore, hyphen, and dot only.
- Names are 1 to 128 characters.
- Use a verb-noun form: `create_shape`, `get_scene_tree`, `export_png`.
- Prefix subsystem tools only when needed: `collab.start_session`.
- Keep the list stable and sorted for caching.

### 10.4 Tool catalog

Implemented data-level subset: export_scene, import_scene, create_backup, restore_backup, list_library, save_to_library, insert_from_library, get_settings, set_settings.

Read and context:

- `list_scenes` returns scene ids, names, and modified times.
- `get_scene` returns one scene with elements and app state.
- `get_scene_tree` returns a compact outline of nodes.
- `get_node` returns one node with full properties.
- `get_selection` returns selected node ids.
- `get_viewport` returns pan, zoom, and visible bounds.
- `get_viewport_screenshot` returns a PNG of the current view.
- `get_history` returns undo and redo depth.
- `search_scenes` searches names and text content.

Atomic edits:

- `create_shape` creates rectangle, diamond, ellipse, line, arrow, text, frame.
- `update_shape` changes geometry or properties.
- `delete_nodes` deletes by id.
- `duplicate_nodes` duplicates by id.
- `group_nodes` and `ungroup_nodes`.
- `reorder_nodes` changes z-order.
- `set_style` sets stroke, fill, opacity, font.
- `add_text` adds or edits text.
- `bind_arrow` binds an arrow endpoint to a shape.

Composite edits:

- `align_nodes` aligns a set of nodes.
- `distribute_nodes` distributes spacing.
- `auto_layout` lays out a group.
- `merge_shapes` runs a boolean operation.

Collaboration:

- `start_session` starts a live session.
- `join_session` joins by token.
- `end_session` ends the session.
- `list_peers` lists connected peers.

Import and export:

- `import_file` imports `.inkflow`, `.excalidraw`, or `.json`.
- `export_png`, `export_svg`, `export_pdf`, `export_json`.
- `create_backup` makes a backup ZIP.
- `restore_backup` restores from a ZIP or folder.

Library:

- `list_library` lists saved shape packs.
- `save_to_library` saves a selection.
- `insert_from_library` inserts a saved pack.

Settings:

- `get_settings` and `set_settings`.
- `get_workspace` and `set_workspace`.

Escape hatch:

- `run_script` runs a sandboxed script against the command layer. Marked
  destructive. Requires confirmation.

Every mutation returns:

- affected node ids.
- new revision number.
- undo token.
- dirty flag.

### 10.5 Resources

Resources are read-only context. Use a custom scheme.

- `inkflow://scenes` lists scenes.
- `inkflow://scenes/{id}` returns one scene.
- `inkflow://scenes/{id}/tree` returns the node tree.
- `inkflow://scenes/{id}/screenshot` returns a PNG.
- `inkflow://selection` returns the current selection.
- `inkflow://library` returns the shape library.

Always return the same data through a tool as well, because not all clients
read resources.

### 10.6 Prompts

Prompts are optional workflows. Examples:

- `clean_up_selection` tidy and align a selection.
- `prepare_export` set up a frame and export.
- `make_mood_board` create a grid of shapes from a list.

Keep them few. Every real action still needs a tool.

### 10.7 Subscriptions

- Use the `subscriptions/listen` stream for change notifications.
- Notify at document level, not per shape.
- Events: scene changed, selection changed, session changed.
- Coalesce rapid changes with a short debounce.
- Clients may ignore subscriptions. The tool loop must still work.

### 10.8 Progress and cancellation

- Long operations accept a progress token and report progress.
- Check cancellation between chunks.
- Cancellation is not a rollback. Return the partial state.

## 11. State sync and real-time updates

- MCP has no protocol-level session. Cross-call state uses explicit ids.
- Every document has a revision number. Mutations include the expected
  revision. A stale revision returns a recoverable error.
- Selection is convenience only. Snapshot it at call start.
- Multiple MCP clients share one document. Serialize mutations on the main
  thread. Return a busy error on conflict.
- The UI updates through events, not through polling.

## 12. Security model

### 12.1 Localhost is not a trust boundary

Current scaffold status: the local HTTP server binds to 127.0.0.1, rejects an unexpected `Origin` when one is present, and can require a bearer token.

- Bind to `127.0.0.1` only.
- Validate the `Origin` header on every request. Return 403 for a bad origin.
- Require a bearer token on every request.
- Validate the `Host` header as defense in depth.

### 12.2 Token

- Generate a random token on first install. Store it in the OS secret store.
- Pass it to clients through the bridge or a config file.
- Never put the token in a URL or query string.
- Scope tokens by permission: `doc:read`, `doc:edit`, `export`, `script:run`.
- Ask for the smallest scope first.

### 12.3 Tool safety

- Mark read-only tools with `readOnlyHint`.
- Mark destructive tools with `destructiveHint`.
- Always keep a human able to deny a tool call.
- Show a visible indicator when an agent edits the canvas.
- Keep an undo path for every mutation.
- Sandbox `run_script`. Add timeouts, audit logging, and confirmation.

### 12.4 Stdio versus HTTP

- Prefer stdio through the bridge. It is simpler and safer.
- Use HTTP only when a client needs a shared endpoint.
- Never open the port to the network.

## 13. Storage and data model

- Keep the existing local-first model. Scenes are JSON files. The current scaffold uses a file-backed scene store under the data root (override with `INKFLOW_DATA_DIR`).
- Use a user-chosen folder as the root. Default:
  - macOS: `~/Library/Application Support/Inkflow/`
  - Windows: `%APPDATA%\Inkflow\`
- Keep IndexedDB inside the app for caches, preferences, and the collab key.
- Store the scene index as a JSON file for fast listing.
- Keep backup ZIP and restore as they are.
- Keep `.inkflow` and `.excalidraw` import and export.

### 13.1 File layout

```
Inkflow/
  config.json
  index.json
  scenes/
    <id>.inkflow
  comments/
    <sceneId>.json
  library.json
  backups/
```

## 14. Auto-update and distribution

### 14.1 Node package path

Status: not implemented. The design keeps a fixed port and a stdio bridge.
- macOS: sign with Developer ID, use Hardened Runtime, notarize.
- Windows: sign with Azure Artifact Signing or an EV certificate. Publish as
  MSIX or Squirrel installer.
- Linux: use the distro package manager. No built-in updater.

### 14.2 Update safety

- Never overwrite local data during an update.
- Run `icm doctor` equivalent checks after update.
- Show a changelog before applying.
- Let the user defer an update.

### 14.3 Code signing

- Budget for Apple Developer ID and Windows signing certificates.
- Unsigned builds trigger Gatekeeper and SmartScreen warnings.

## 15. Features: keep, add, drop

### 15.1 Keep

- Hand-drawn canvas and all tools.
- Undo and redo.
- Export PNG, SVG, PDF, JSON, `.inkflow`.
- Import `.inkflow`, `.excalidraw`, `.json`.
- Dashboard, search, favorites, collections.
- Backup and restore.
- Dark theme and theme tokens.
- Live sessions over WebRTC.
- Host handover.
- Comments and presence.

### 15.2 Add

- Native window with dock icon and file associations.
- Fixed local URL.
- MCP server and bridge.
- Command layer shared by UI and MCP.
- File watcher for external edits.
- Native notifications for agent actions.
- Single instance handling.
- Auto-update.
- Optional branded local domain (for example `inflow.app`) that resolves to the
  same instance.

### 15.3 Drop or defer

- Cloud Worker as a required dependency. Keep it optional for sharing.
- D1 as the primary store. Move to local files.
- Account and team management in the core app. Keep for optional hosted mode.
- Real-time CRDT co-editing. Keep the current op-based model.

## 16. Migration plan

Phase 0: Audit. List every UI action and map it to a command. (1 week)

Phase 1: Node package shell. Serve the built web app with a static file server. Keep IndexedDB.
Serve the app from a local folder. (2 weeks)

Phase 2: Local store. Replace IndexedDB primary storage with files on disk.
Keep IndexedDB for caches. (2 weeks)

Phase 3: Command layer. Move all editor actions into a typed registry.
Route UI through it. (3 weeks)

Phase 4: Local HTTP server. Serve the editor at `127.0.0.1:PORT`. Add
single instance lock. (1 week)

Phase 5: MCP adapter. Add Streamable HTTP endpoint. Implement read tools
first. (2 weeks)

Phase 6: MCP edit tools. Implement all mutation tools with undo and revision
checks. (3 weeks)

Phase 7: MCP bridge. Add stdio bridge for clients that need it. (1 week)

Phase 8: Export, import, backup, library, and settings tools. (2 weeks)

Phase 9: Collaboration tools and live session control. (2 weeks)

Phase 10: Security hardening. Origin validation, token scopes, sandbox for
scripts. (1 week)

Phase 11: Auto-update, signing, and installers. (2 weeks)

Phase 12: Beta and polish. (2 weeks)

Total: about 24 weeks for one developer, less with a team.

## 17. Risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Port conflict on the fixed URL | App fails to start | Discovery file, clear error, configurable port |
| Second instance breaks single-instance guarantee | Data races | Lock before bind, bridge in proxy mode |
| MCP tool drift from UI | Inconsistent behavior | One command layer, generated schemas |
| Agent edits without user awareness | Trust loss | Visible indicator, undo, confirmation for destructive tools |
| Large screenshots bloat context | Slow agents | Region thumbnails, caps, pagination |
| System webview differences on Tauri | UI bugs | Use the same web code for all clients. |
| Signing cost and delay | Late shipping | Budget early, test signing in CI |
| Migration breaks existing scenes | Data loss | Keep IndexedDB reader, import path, backups |
| Multiple MCP clients race | Corrupt state | Mutation queue, revision checks, busy errors |

## 18. Open questions

1. Should the local URL port be fixed or auto-assigned with a discovery file?
   Fixed is simpler for users. Auto-assigned is safer. Recommend fixed with
   fallback.
2. Should the bridge start the app if it is not running? Recommend yes, but
   only with a clear status and a timeout.
3. Should live collaboration stay on Cloudflare or move to a local relay?
   Keep Cloudflare for sharing. Local-only mode can disable it.
4. Should we ship a Linux build in v1? Recommend macOS and Windows first.
5. Should `run_script` ship in v1? Recommend defer until the tool set is
   stable.
6. Should the branded local domain be enabled by default or opt-in? Recommend
   opt-in, because it needs admin rights or a privileged helper.

## 19. Appendix: mermaid component diagram

```mermaid
flowchart LR
    U[User browser] --> H[Local HTTP server]
    H --> W[Web app static files]
    U --> B[MCP bridge stdio]
    B --> H
    H --> C[Command layer]
    H --> X[MCP adapter]
    C --> S[Local store]
```

## 20. References

- MCP transports: https://modelcontextprotocol.io/specification/2026-07-28/basic/transports
- MCP tools: https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- MCP resources: https://modelcontextprotocol.io/specification/2026-07-28/server/resources
- MCP security best practices: https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices
- Tauri updater: https://v2.tauri.app/plugin/updater
- Tauri single instance: https://v2.tauri.app/plugin/single-instance
- Wails updater: https://wails.io/guides/updater
- Blender MCP: https://projects.blender.org/lab/blender_mcp
- Figma MCP: https://developers.figma.com/docs/figma-mcp-server/local-server-installation
```

This is the design. It is a plan and spec.
